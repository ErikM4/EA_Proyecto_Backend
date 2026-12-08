import mongoose, { Document, Schema } from 'mongoose';

export type ChatMessageType = 'text' | 'activity_invite' | 'friend_joined_activity';

export interface IChatMessageActivity {
    _id: mongoose.Types.ObjectId;
    title: string;
    category?: string;
    startTime?: Date;
    addressName?: string;
}

export interface IChatMessage extends Document {
    room: string;
    userId: mongoose.Types.ObjectId;
    userName: string;
    type: ChatMessageType;
    text: string;
    activity?: IChatMessageActivity;
    createdAt: Date;
}

// Este modelo guarda los mensajes para poder mostrar el historial de cada sala.
const ChatMessageSchema: Schema = new Schema(
    {
        room: { type: String, required: true },
        userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
        userName: { type: String, required: true },
        type: { type: String, enum: ['text', 'activity_invite', 'friend_joined_activity'], default: 'text' },
        text: { type: String, required: true, maxlength: 2000 },
        activity: {
            type: {
                _id: { type: Schema.Types.ObjectId, ref: 'Activity', required: true },
                title: { type: String, required: true },
                category: { type: String },
                startTime: { type: Date },
                addressName: { type: String }
            },
            default: undefined
        }
    },
    {
        timestamps: true,
        versionKey: false
    }
);

// Este índice ayuda a cargar primero los mensajes más recientes de una sala.
ChatMessageSchema.index({ room: 1, createdAt: -1 });

export default mongoose.model<IChatMessage>('ChatMessage', ChatMessageSchema);
