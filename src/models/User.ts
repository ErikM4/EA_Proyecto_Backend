import mongoose, { Document, Schema } from 'mongoose';

import Logging from '../library/Logging';
import { hashPassword } from '../utils/password';

// Roles que puede tener un usuario.
// ADMIN gestiona usuarios, actividades y reportes.
// USER puede consultar las actividades e inscribirse.
export const USER_ROLES = ['USER', 'ADMIN', 'STORE_HOST'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const AUTH_PROVIDERS = ['local', 'google'] as const;
export type AuthProvider = (typeof AUTH_PROVIDERS)[number];

export const STORE_HOST_STATUSES = ['none', 'pending', 'approved', 'rejected'] as const;
export type StoreHostStatus = (typeof STORE_HOST_STATUSES)[number];

// Subdocumento de ubicación habitual en estándar GeoJSON
export interface IUserLocation {
    type: 'Point';
    coordinates?: [number, number]; // [longitud, latitud]
    addressName: string;
}

export interface IUserPreferences {
    favoriteCategories: string[];
    location?: IUserLocation | null;
    radiusKm: number;
}

// Definimos los datos que puede tener un usuario.
// Un usuario es quien inicia sesión en la aplicación.
export interface IUser {
    name: string;
    email: string;
    password?: string;
    role: UserRole;
    authProvider?: AuthProvider;
    googleId?: string | null;
    avatarUrl?: string;
    bio?: string;
    storeHostStatus?: StoreHostStatus;
    storeRequestNote?: string | null;
    preferences?: IUserPreferences;
    friends?: mongoose.Types.ObjectId[];
    friendRequests?: mongoose.Types.ObjectId[];
    isBanned: boolean;
    refreshTokenHash?: string | null;

    // Estas fechas indican si la cuenta está archivada.
    deleted: boolean;
    deletedAt?: Date | null;
}

// Tipos usados para crear y leer los tokens de sesión.

// Lo que guardamos dentro del access token (el "payload" del JWT).
// sub (subject) es el id del usuario y role su rol. La librería añade además iat (cuándo se
// firmó) y exp (cuándo caduca).
// Ojo: el payload de un JWT no está cifrado, solo firmado. Cualquiera puede leerlo (por ejemplo
// en jwt.io), así que nunca se pone aquí la contraseña ni nada privado.
export interface AccessTokenPayload {
    sub: string;
    role: UserRole;
}

// Lo que guardamos dentro del refresh token: solo el id del usuario.
// El rol no hace falta, porque al renovar se vuelve a leer el usuario de la base de datos.
export interface RefreshTokenPayload {
    sub: string;
}

// El usuario con sesión que el middleware VerifyToken deja en req.user
export interface AuthUser {
    id: string;
    role: UserRole;
}

// Esta interfaz junta los datos del usuario con las propiedades de un documento de MongoDB
export interface IUserModel extends IUser, Document {}

const UserPreferenceLocationSchema = new Schema<IUserLocation>(
    {
        type: { type: String, enum: ['Point'], default: 'Point', required: true },
        coordinates: {
            type: [Number],
            required: true,
            validate: {
                validator: (coords: number[]) =>
                    Array.isArray(coords) &&
                    coords.length === 2 &&
                    Number.isFinite(coords[0]) &&
                    Number.isFinite(coords[1]) &&
                    coords[0] >= -180 &&
                    coords[0] <= 180 &&
                    coords[1] >= -90 &&
                    coords[1] <= 90,
                message: 'Las coordenadas deben ser [longitud, latitud] dentro de [-180, 180] y [-90, 90]'
            }
        },
        addressName: { type: String, required: true, trim: true }
    },
    { _id: false }
);

const UserPreferencesSchema = new Schema<IUserPreferences>(
    {
        favoriteCategories: {
            type: [{ type: String, uppercase: true, trim: true }],
            default: []
        },
        location: {
            type: UserPreferenceLocationSchema,
            required: false,
            default: undefined
        },
        radiusKm: {
            type: Number,
            min: [1, 'El radio máximo debe ser de al menos 1 km'],
            default: 10
        }
    },
    { _id: false }
);

const UserSchema: Schema = new Schema(
    {
        // El nombre es el que se ve en la aplicacion (por ejemplo, en el chat)
        name: { type: String, required: true, trim: true },

        // El email es con lo que se inicia sesion, asi que no puede repetirse.
        // Lo guardamos en minusculas para que Ana@example.com y ana@example.com sean el mismo
        email: { type: String, required: true, lowercase: true, trim: true },

        // La contraseña se guarda cifrada (ver el hook de abajo) y no sale en las consultas:
        // para leerla hay que pedirla a proposito con .select('+password').
        // Es opcional cuando el usuario se registra directamente con Google.
        password: {
            type: String,
            required: function (this: IUserModel) {
                return this.authProvider !== 'google';
            },
            select: false
        },

        // Proveedor de autenticación inicial e identificador de Google (si se vinculó)
        authProvider: { type: String, enum: AUTH_PROVIDERS, default: 'local' },
        googleId: { type: String, default: null },

        // Si no se indica, un usuario nuevo es user. Los admin se crean con el seed
        role: { type: String, enum: USER_ROLES, default: 'USER' },
        avatarUrl: { type: String, default: null },
        bio: { type: String, default: null },
        storeHostStatus: { type: String, enum: STORE_HOST_STATUSES, default: 'none' },
        storeRequestNote: { type: String, trim: true, default: null },
        preferences: {
            type: UserPreferencesSchema,
            required: false,
            default: () => ({ favoriteCategories: [], radiusKm: 10 })
        },
        friends: { type: [{ type: Schema.Types.ObjectId, ref: 'User' }], default: [] },
        friendRequests: { type: [{ type: Schema.Types.ObjectId, ref: 'User' }], default: [] },
        isBanned: { type: Boolean, default: false },

        // Estos campos permiten archivar la cuenta sin borrarla de la base de datos.
        deleted: { type: Boolean, default: false },
        deletedAt: { type: Date, default: null },

        // Guardamos el hash del refresh token para poder invalidarlo si el usuario cierra sesion
        refreshTokenHash: { type: String, select: false, default: null }
    },
    {
        // Mongoose crea automaticamente las fechas de creacion y actualizacion
        timestamps: true,

        // Quitamos el campo que usa Mongoose para controlar las versiones
        versionKey: false,

        // Al convertir el usuario a JSON quitamos la contraseña, por si alguna vez se ha leido
        toJSON: {
            transform: (document, result: Record<string, unknown>) => {
                delete result.password;
                // El resumen del token tampoco debe aparecer en una respuesta pública.
                delete result.refreshTokenHash;
                return result;
            }
        }
    }
);

// Este índice permite repetir un correo cuando la cuenta anterior está archivada.
UserSchema.index({ email: 1 }, { unique: true, partialFilterExpression: { deleted: false } });
UserSchema.index({ googleId: 1 }, { unique: true, partialFilterExpression: { deleted: false, googleId: { $type: 'string' } } });

// Este hook se ejecuta antes de guardar un usuario en la base de datos
UserSchema.pre('save', async function () {
    // Si la contraseña no ha cambiado o no existe (cuenta creada con Google), no la ciframos
    if (!this.isModified('password') || !this.password) {
        return;
    }

    // Guardamos la contraseña cifrada en lugar de la original
    this.password = await hashPassword(String(this.password));
});

// Este hook se ejecuta despues de guardar correctamente el usuario
UserSchema.post('save', function (user) {
    // Simulamos el envio de un email de bienvenida
    // En este caso simplemente lo mostramos en los logs
    Logging.info(`Email simulation: welcome email sent to ${user.email}`);
});

export default mongoose.model<IUserModel>('User', UserSchema);
