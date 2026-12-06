export interface ChatUser {
  socketId: string;
  username: string;
}

export interface GroupMessage {
  room: string;
  message: string;
}

export interface PrivateMessage {
  to: string;
  message: string;
}

export interface AckResponse {
  success: boolean;
  error?: string;
  socketId?: string;
  room?: string;
}

export type AckCallback = (response: AckResponse) => void;

export interface ChatMessage {
  id: string;
  type: 'group' | 'private';
  from: string;
  username: string;
  message: string;
  createdAt: string;
  room?: string;
  to?: string;
  recipientName?: string;
}
