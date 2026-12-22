import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import User, { UserRole } from '../../src/models/User';

let mongoServer: MongoMemoryServer | null = null;

export const connectTestDb = async () => {
    if (mongoose.connection.readyState === 1) {
        return;
    }

    const externalUri = process.env.TEST_MONGO_URL;
    if (externalUri) {
        await mongoose.connect(externalUri);
        return;
    }

    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
};

export const clearTestDb = async () => {
    const collections = mongoose.connection.collections;
    for (const key of Object.keys(collections)) {
        await collections[key].deleteMany({});
    }
};

export const disconnectTestDb = async () => {
    if (mongoose.connection.readyState !== 0) {
        await mongoose.connection.dropDatabase();
        await mongoose.connection.close();
    }
    if (mongoServer) {
        await mongoServer.stop();
        mongoServer = null;
    }
};

export const seedUser = async (overrides: {
    name?: string;
    email: string;
    password: string;
    role?: UserRole;
}) => {
    const user = new User({
        name: overrides.name ?? 'Test User',
        email: overrides.email,
        password: overrides.password,
        role: overrides.role ?? 'USER'
    });
    return user.save();
};
