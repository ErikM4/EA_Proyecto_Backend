import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { OAuth2Client } from 'google-auth-library';
import { config } from '../config/config';
import User, { AccessTokenPayload, IUser, IUserModel, RefreshTokenPayload } from '../models/User';
import Logging from '../library/Logging';
import NotificationService from './NotificationService';
import { verifyPassword } from '../utils/password';

const googleClient = new OAuth2Client();

interface GoogleIdentity {
    sub: string;
    email: string;
    emailVerified: boolean;
    name?: string;
    picture?: string;
}

const createHttpError = (status: number, message: string) => {
    const error = new Error(message) as Error & { status?: number };
    error.status = status;
    return error;
};

// Creamos un resumen del token para guardarlo sin conservar el token original.
const hashToken = (token: string) => crypto.createHash('sha256').update(token).digest('hex');

// Este token acompaña las peticiones protegidas y dura poco tiempo.
export const signAccessToken = (user: IUserModel) => {
    const payload: AccessTokenPayload = { sub: String(user._id), role: user.role };

    return jwt.sign(payload, config.jwt.secret, { expiresIn: config.jwt.expiresIn });
};

// Este token sirve para pedir otro token de acceso y se guarda en una cookie protegida.
export const signRefreshToken = (user: IUserModel) => {
    const payload: RefreshTokenPayload = { sub: String(user._id) };

    return jwt.sign(payload, config.jwt.refreshSecret, { expiresIn: config.jwt.refreshExpiresIn });
};

// Emite el par de tokens y guarda el hash del refresh token para poder invalidarlo al salir.
const issueSession = async (user: IUserModel) => {
    const refreshToken = signRefreshToken(user);
    await User.updateOne({ _id: user._id }, { refreshTokenHash: hashToken(refreshToken) });

    return {
        token: signAccessToken(user),
        refreshToken,
        // toJSON() quita la contraseña y el refreshTokenHash del usuario antes de devolverlo
        user: user.toJSON()
    };
};

// El registro público siempre usa el rol USER definido por defecto en el modelo.
// Si solicita cuenta de tienda (STORE_HOST), queda pendiente hasta aprobación de un ADMIN.
export const register = async (
    data: Pick<IUser, 'name' | 'email' | 'password'> & {
        requestStoreHost?: boolean;
        storeRequestNote?: string;
    }
) => {
    const isStoreRequest = Boolean(data.requestStoreHost);
    const cleanedNote = data.storeRequestNote?.trim();

    const user = new User({
        name: data.name,
        email: data.email,
        password: data.password,
        role: 'USER',
        storeHostStatus: isStoreRequest ? 'pending' : 'none',
        storeRequestNote: isStoreRequest && cleanedNote ? cleanedNote : null
    });

    const savedUser = await user.save();

    if (isStoreRequest) {
        try {
            const admins = await User.find({ role: 'ADMIN', deleted: false, isBanned: false }).select('_id').lean();
            await NotificationService.createManyNotifications(
                admins.map((admin) => ({
                    recipientId: String(admin._id),
                    type: 'STORE_HOST_REQUEST',
                    title: 'Nueva solicitud de tienda',
                    message: `${savedUser.name} (${savedUser.email}) ha solicitado el rol de tienda (STORE_HOST). Revísalo en el Backoffice.`,
                    actorId: String(savedUser._id)
                }))
            );
        } catch (notifyError) {
            Logging.error(notifyError);
        }
    }

    return savedUser;
};

// Comprueba los datos de acceso y devuelve la sesión si son correctos.
export const login = async (email: string, password: string) => {
    // La contraseña tiene select: false en el modelo, asi que hay que pedirla a proposito
    const user = await User.findOne({ email: email.toLowerCase(), deleted: false }).select('+password');

    // Si el email no existe, no tiene contraseña local o no coincide, devolvemos lo mismo (null).
    if (!user || !user.password || !(await verifyPassword(password, user.password))) {
        return null;
    }

    if (user.isBanned) {
        throw createHttpError(403, 'Tu cuenta está suspendida.');
    }

    return issueSession(user);
};

async function verifyGoogleCredential(
    input: { credential?: string; accessToken?: string },
    clientIds: string[]
): Promise<GoogleIdentity> {
    if (input.credential) {
        try {
            const ticket = await googleClient.verifyIdToken({
                idToken: input.credential,
                audience: clientIds
            });
            const payload = ticket.getPayload();
            if (!payload?.sub || !payload.email) {
                throw new Error('Missing claims');
            }
            return {
                sub: payload.sub,
                email: payload.email,
                emailVerified: Boolean(payload.email_verified),
                name: payload.name,
                picture: payload.picture
            };
        } catch {
            throw createHttpError(401, 'El token de Google no es válido o ha caducado.');
        }
    }

    if (input.accessToken) {
        try {
            const tokenInfo = await googleClient.getTokenInfo(input.accessToken);
            if (!tokenInfo.aud || !clientIds.includes(tokenInfo.aud)) {
                throw createHttpError(401, 'El token de Google no corresponde a esta aplicación.');
            }

            const userInfoResponse = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
                headers: { Authorization: `Bearer ${input.accessToken}` }
            });
            if (!userInfoResponse.ok) {
                throw new Error('Userinfo fetch failed');
            }
            const userInfo = (await userInfoResponse.json()) as {
                sub?: string;
                email?: string;
                email_verified?: boolean;
                name?: string;
                picture?: string;
            };
            if (!userInfo.sub || !userInfo.email) {
                throw new Error('Missing userinfo claims');
            }

            return {
                sub: userInfo.sub,
                email: userInfo.email,
                emailVerified: Boolean(userInfo.email_verified),
                name: userInfo.name,
                picture: userInfo.picture
            };
        } catch (error) {
            if ((error as Error & { status?: number }).status === 401) {
                throw error;
            }
            throw createHttpError(401, 'El token de acceso de Google no es válido o ha caducado.');
        }
    }

    throw createHttpError(422, 'Falta el token de Google.');
}

// Verifica el token recibido de Google (id_token o access_token), busca o crea el usuario y devuelve la sesión JWT.
export const loginWithGoogle = async (input: { credential?: string; accessToken?: string }) => {
    const clientIds = config.google.clientIds;
    if (clientIds.length === 0) {
        throw createHttpError(503, 'El inicio de sesión con Google no está configurado en el servidor.');
    }

    const identity = await verifyGoogleCredential(input, clientIds);

    if (!identity.emailVerified) {
        throw createHttpError(401, 'No se pudo verificar el correo electrónico de la cuenta de Google.');
    }

    const email = identity.email.toLowerCase().trim();
    const googleId = identity.sub;
    const displayName = identity.name?.trim() || email.split('@')[0];

    let user = await User.findOne({
        deleted: false,
        $or: [{ googleId }, { email }]
    });

    if (user) {
        if (user.isBanned) {
            throw createHttpError(403, 'Tu cuenta está suspendida.');
        }

        let needsSave = false;
        if (!user.googleId) {
            user.googleId = googleId;
            needsSave = true;
        }
        if (!user.avatarUrl && identity.picture) {
            user.avatarUrl = identity.picture;
            needsSave = true;
        }
        if (needsSave) {
            await user.save();
        }
    } else {
        user = new User({
            name: displayName,
            email,
            googleId,
            authProvider: 'google',
            avatarUrl: identity.picture ?? undefined,
            role: 'USER'
        });
        await user.save();
    }

    return issueSession(user);
};

// Comprueba que el token de renovación sigue guardado para esa cuenta.
export const refresh = async (refreshToken: string) => {
    const payload = jwt.verify(refreshToken, config.jwt.refreshSecret) as RefreshTokenPayload;

    // Volvemos a leer el usuario de la base de datos: asi el token nuevo lleva su rol actual
    const user = await User.findById(payload.sub).select('+refreshTokenHash');
    if (!user || user.deleted || user.isBanned || user.refreshTokenHash !== hashToken(refreshToken)) {
        return null;
    }

    return { token: signAccessToken(user) };
};

// Al cerrar sesión quitamos el resumen para que no se pueda renovar el acceso.
export const logout = async (refreshToken: string) => {
    const payload = jwt.verify(refreshToken, config.jwt.refreshSecret) as RefreshTokenPayload;

    await User.updateOne({ _id: payload.sub }, { refreshTokenHash: null });
};

export default { register, login, loginWithGoogle, refresh, logout };
