import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
  OnGatewayConnection,
  OnGatewayDisconnect,
  Ack,
} from '@nestjs/websockets';

import { Server, Socket } from 'socket.io';

import { randomUUID } from 'node:crypto';

import type {
  ChatUser,
  GroupMessage,
  PrivateMessage,
  ChatMessage,
  AckCallback,
} from './chat.model.js';

@WebSocketGateway({
  cors: {
    origin: ['http://localhost:5173', 'http://127.0.0.1:5173'],
  },
})
export class ChatGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server!: Server;

  private users = new Map<string, ChatUser>();

  // ==============================
  // CONNECTION
  // ==============================

  handleConnection(client: Socket) {
    console.log('Connected:', client.id);
  }

  // ==============================
  // DISCONNECTION
  // ==============================

  handleDisconnect(client: Socket) {
    this.users.delete(client.id);

    this.broadcastUsers();

    console.log('Disconnected:', client.id);
  }

  // ==============================
  // REGISTER USER
  // ==============================

  @SubscribeMessage('register')
  register(
    @MessageBody() username: string,
    @ConnectedSocket() client: Socket,
    @Ack() ack: AckCallback,
  ) {
    console.log('Register received:', username);

    if (
      typeof username !== 'string' ||
      !username.trim() ||
      username.length > 50
    ) {
      ack({
        success: false,
        error: 'Invalid username',
      });

      return;
    }

    const user: ChatUser = {
      socketId: client.id,
      username: username.trim(),
    };

    this.users.set(client.id, user);

    this.broadcastUsers();

    ack({
      success: true,
      socketId: client.id,
    });

    console.log('User registered:', user);
  }

  // ==============================
  // JOIN ROOM
  // ==============================

  @SubscribeMessage('joinRoom')
  async joinRoom(
    @MessageBody() room: string,
    @ConnectedSocket() client: Socket,
    @Ack() ack: AckCallback,
  ) {
    const user = this.users.get(client.id);

    if (!user) {
      ack({
        success: false,
        error: 'Register first',
      });

      return;
    }

    if (typeof room !== 'string' || !/^[a-zA-Z0-9_-]{1,50}$/.test(room)) {
      ack({
        success: false,
        error: 'Invalid room name',
      });

      return;
    }

    const roomName = `room:${room}`;

    try {
      await client.join(roomName);

      this.server.to(roomName).emit('systemMessage', {
        room,
        message: `${user.username} joined`,
      });

      ack({
        success: true,
        room,
      });

      console.log(`${user.username} joined ${room}`);
    } catch {
      ack({
        success: false,
        error: 'Could not join room',
      });
    }
  }

  // ==============================
  // LEAVE ROOM
  // ==============================

  @SubscribeMessage('leaveRoom')
  async leaveRoom(
    @MessageBody() room: string,
    @ConnectedSocket() client: Socket,
    @Ack() ack: AckCallback,
  ) {
    const user = this.users.get(client.id);

    if (
      !user ||
      typeof room !== 'string' ||
      !client.rooms.has(`room:${room}`)
    ) {
      ack({
        success: false,
        error: 'Room membership not found',
      });

      return;
    }

    const roomName = `room:${room}`;

    try {
      await client.leave(roomName);

      this.server.to(roomName).emit('systemMessage', {
        room,
        message: `${user.username} left`,
      });

      ack({
        success: true,
        room,
      });
    } catch {
      ack({
        success: false,
        error: 'Could not leave room',
      });
    }
  }

  // ==============================
  // GROUP MESSAGE
  // ==============================

  @SubscribeMessage('groupMessage')
  sendGroupMessage(
    @MessageBody() data: GroupMessage,
    @ConnectedSocket() client: Socket,
    @Ack() ack: AckCallback,
  ) {
    const user = this.users.get(client.id);

    if (!user) {
      ack({
        success: false,
        error: 'Register first',
      });

      return;
    }

    if (
      !data ||
      typeof data.room !== 'string' ||
      typeof data.message !== 'string' ||
      !data.message.trim() ||
      data.message.length > 2000
    ) {
      ack({
        success: false,
        error: 'Invalid message',
      });

      return;
    }

    const roomName = `room:${data.room}`;

    if (!client.rooms.has(roomName)) {
      ack({
        success: false,
        error: 'Join the room first',
      });

      return;
    }

    const message: ChatMessage = {
      id: randomUUID(),
      type: 'group',
      from: client.id,
      username: user.username,
      room: data.room,
      message: data.message.trim(),
      createdAt: new Date().toISOString(),
    };

    this.server.to(roomName).emit('receiveMessage', message);

    ack({
      success: true,
    });

    console.log('Group message:', message);
  }

  // ==============================
  // PRIVATE MESSAGE
  // ==============================

  @SubscribeMessage('privateMessage')
  sendPrivateMessage(
    @MessageBody() data: PrivateMessage,
    @ConnectedSocket() client: Socket,
    @Ack() ack: AckCallback,
  ) {
    const sender = this.users.get(client.id);

    if (!sender) {
      ack({
        success: false,
        error: 'Register first',
      });

      return;
    }

    if (
      !data ||
      typeof data.to !== 'string' ||
      typeof data.message !== 'string' ||
      !data.message.trim() ||
      data.message.length > 2000
    ) {
      ack({
        success: false,
        error: 'Invalid message',
      });

      return;
    }

    const receiver = this.users.get(data.to);

    if (!receiver) {
      ack({
        success: false,
        error: 'User is offline',
      });

      return;
    }

    const message: ChatMessage = {
      id: randomUUID(),
      type: 'private',
      from: client.id,
      username: sender.username,
      to: receiver.socketId,
      recipientName: receiver.username,
      message: data.message.trim(),
      createdAt: new Date().toISOString(),
    };

    // Send to both sender and receiver

    this.server
      .to(receiver.socketId)
      .to(client.id)
      .emit('receiveMessage', message);

    ack({
      success: true,
    });

    console.log('Private message:', message);
  }

  // ==============================
  // ONLINE USERS
  // ==============================

  private broadcastUsers() {
    this.server.emit('users', Array.from(this.users.values()));
  }
}
