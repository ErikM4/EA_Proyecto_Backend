import express from 'express';
import cookieParser from 'cookie-parser';
import swaggerUi from 'swagger-ui-express';
import { Cors } from './middleware/Cors';
import Logger from './middleware/Logger';
import ErrorHandler from './middleware/ErrorHandler';
import swaggerDocument from './config/swagger';
import authRoutes from './routes/Auth';
import userRoutes from './routes/User';
import activityRoutes from './routes/Activity';
import reportRoutes from './routes/Report';
import categoryRoutes from './routes/Category';
import notificationRoutes from './routes/Notification';

export const createApp = () => {
    const app = express();

    if (process.env.NODE_ENV !== 'test') {
        app.use(Logger);
    }

    app.use(express.urlencoded({ extended: true }));
    app.use(express.json());
    app.use(cookieParser());

    /** CORS */
    // Con cookies no vale origin '*': hay que indicar el origen del front y activar credentials
    app.use(Cors);

    /** Routes */
    app.use('/auth', authRoutes);
    app.use('/users', userRoutes);
    app.use('/activities', activityRoutes);
    app.use('/reports', reportRoutes);
    app.use('/categories', categoryRoutes);
    app.use('/notifications', notificationRoutes);
    app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));

    /** Healthcheck */
    /**
     * @openapi
     * /ping:
     *   get:
     *     tags: [Health]
     *     summary: Comprueba que la API está viva
     *     security: []
     *     responses:
     *       200:
     *         description: La API responde
     *         content:
     *           application/json:
     *             example: { hello: world }
     */
    app.get('/ping', (req, res) => res.status(200).json({ hello: 'world' }));

    /** Error handling */
    app.use((req, res, next) => {
        next(new Error('Not found'));
    });

    app.use(ErrorHandler);

    return app;
};
