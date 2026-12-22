import http from 'http';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-key-for-e2e';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'test-jwt-refresh-secret-key-for-e2e';
process.env.CORS_ORIGIN = process.env.CORS_ORIGIN || 'http://localhost:4200,http://localhost:5173,http://localhost:8081';
process.env.SERVER_PORT = process.env.SERVER_PORT || '1337';

async function main() {
    const mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());

    const { createApp } = await import('../../src/app');
    const { attachChat } = await import('../../src/services/ChatService');
    const { DEFAULT_ADMIN } = await import('../../src/seed-data');
    const { default: User } = await import('../../src/models/User');

    await User.create({
        name: DEFAULT_ADMIN.name,
        email: DEFAULT_ADMIN.email,
        password: DEFAULT_ADMIN.password,
        role: 'ADMIN'
    });

    const app = createApp();
    const server = http.createServer(app);
    attachChat(server);

    const port = Number(process.env.SERVER_PORT);
    server.listen(port, () => {
        process.stdout.write(`E2E backend ready on http://localhost:${port}\n`);
    });

    const shutdown = async () => {
        server.close();
        await mongoose.connection.close();
        await mongoServer.stop();
        process.exit(0);
    };

    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
}

main().catch((err) => {
    process.stderr.write(`${err}\n`);
    process.exit(1);
});
