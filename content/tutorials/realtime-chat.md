### Membangun backend obrolan waktu nyata di Node.js

Bangun backend obrolan waktu nyata di Node.js dengan NestJS dan Socket.IO: WebSocket terautentikasi, ruang (*room*), riwayat pesan di PostgreSQL, dan status kehadiran (*presence*).

Obrolan ini memiliki ruang dengan anggota, pesan yang datang secara langsung melalui WebSocket dan disimpan di PostgreSQL, riwayat yang ditelusuri klien halaman demi halaman melalui REST, serta indikator kehadiran dan mengetik. Backend obrolan terlihat sederhana sampai Anda bertanya apa yang terjadi pada kasus tepi: pengguna yang meninggalkan ruang dengan tab masih terbuka, pesan yang disiarkan lalu hilang saat *restart*, token yang kedaluwarsa di tengah koneksi, klien yang mengirim seribu pesan per detik. Tutorial ini membahas semua itu.

Pada akhirnya, API ini akan:

- Menerima koneksi [Socket.IO](https://socket.io/) yang masuk menggunakan access token yang sama dengan route REST, dan menutup setiap koneksi saat tokennya kedaluwarsa.
- Menyimpan setiap pesan di PostgreSQL sebelum menyiarkannya, dan memeriksa bahwa pengirim adalah anggota ruang dalam pernyataan yang sama yang menyimpannya, pada setiap pesan.
- Memvalidasi setiap pesan yang dikirim klien dengan schema Zod, dan menjawab penolakan dengan kode status yang dapat ditindaklanjuti klien.
- Menyajikan riwayat ruang melalui REST, satu halaman setiap kali, dengan paginasi *keyset*.
- Menampilkan siapa saja yang membuka suatu ruang, dan siapa yang sedang mengetik.
- Membatasi seberapa cepat setiap pengguna mengirim pesan.
- Membuktikan semuanya dalam pengujian *end-to-end* dengan klien Socket.IO sungguhan, terhadap server yang sedang berjalan.

Ini dimulai dari API pada [Membangun REST API dengan autentikasi JWT](/tutorials/rest-api-jwt-authentication), yang memasukkan pengguna dengan access dan refresh token, memvalidasi request dengan Zod, dan menyimpan datanya di PostgreSQL melalui Drizzle. Tutorial ini tidak menjelaskan ulang bagian-bagian tersebut.

Berikut adalah endpoint dan event WebSocket, beserta bagian yang menambahkannya masing-masing:

| Endpoint atau event | Bagian |
| --- | --- |
| `POST /auth/sign-up`, `POST /auth/token`, `POST /auth/token/refresh`, `POST /auth/token/revoke`, `GET /me`, `GET /health/live`, `GET /health/ready` | [Mulai dari API JWT](/tutorials/realtime-chat#mulai-dari-api-jwt) |
| `POST /rooms`, `GET /rooms`, `POST /rooms/:id/members`, `DELETE /rooms/:id/members/me`, `GET /rooms/:id/messages` | [Sediakan ruang dan riwayat melalui REST](/tutorials/realtime-chat#ekspos-ruangan-dan-riwayat-melalui-rest) |
| Event `join`, `leave`, `message`, dan `typing` yang dikirim klien; event `message`, `presence`, `typing`, dan `exception` yang dikirim server | [Tambahkan WebSocket gateway](/tutorials/realtime-chat#tambahkan-websocket-gateway) |

> info **Petunjuk** Aplikasi yang sudah selesai tersedia di GitHub sebagai [nestjs/example-realtime-chat](https://github.com/nestjs/example-realtime-chat), lengkap dengan pengujian dan alur kerja CI-nya.

#### Mulai dari API JWT

Buat proyek, lalu pasang semua yang digunakan tutorial ini. Ini adalah package dari tutorial JWT ditambah [`@nestjs/websockets`](/websockets/gateways) dengan platform Socket.IO-nya, dan `socket.io-client` untuk pengujian:

```bash
$ npm i -g @nestjs/cli
$ nest new chat-api --minimal
$ cd chat-api
$ npm uninstall @nestjs/platform-express @types/express
$ npm i --save @nestjs/platform-node zod @nestjs/config @nestjs/drizzle drizzle-orm@rc pg @nestjs/authentication @nestjs/throttler @nestjs/swagger @nestjs/terminus @nestjs/websockets @nestjs/platform-socket.io socket.io
$ npm i --save-dev drizzle-kit@rc @types/pg @nestjs/testing vitest vite @electric-sql/pglite socket.io-client
```

Kemudian ambil berkas-berkas ini dari [tutorial JWT yang telah selesai](/tutorials/rest-api-jwt-authentication#proses-masuk-pengguna-dengan-jwt), apa adanya:

- `src/config.ts`, `src/main.ts`, `drizzle.config.ts`, dan `vitest.config.e2e.ts`
- semua yang berada di bawah `src/auth/`, `src/users/`, dan `src/health/`
- `test/refresh-token.store.e2e-spec.ts`

Biarkan `src/notes/` dan folder `drizzle/` milik tutorial JWT: migrasi pertama aplikasi ini berasal dari schema-nya sendiri di bagian berikutnya. Ganti nama catatan (*notes*) menjadi obrolan (*chat*) di tempat-tempat penamaannya: `realm` pada `JwtAuth` (`'chat'`) dan judul dokumen OpenAPI di `main.ts`. Tambahkan skrip pengujian ke `package.json`:

```json
"test:e2e": "vitest run --config ./vitest.config.e2e.ts"
```

Terakhir, tambahkan URL basis data dan `JWT_SECRET` ke `.env`, seperti pada tutorial JWT, dengan basis data khusus untuk obrolan:

```bash
$ docker run -d --name chat-db -e POSTGRES_PASSWORD=chat -e POSTGRES_DB=chat -p 5432:5432 postgres:17
```

URL-nya diletakkan di `.env`, di sebelah *signing secret*:

```bash
DATABASE_URL=postgres://postgres:chat@localhost:5432/chat
# Generate with: openssl rand -base64 32
JWT_SECRET=
```

#### Rancang schema

Seluruh schema dalam satu berkas. Tabel pengguna dan refresh token berasal dari tutorial JWT:

```typescript
@@filename(src/database/schema)
import { bigint, boolean, index, jsonb, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';

const at = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  createdAt: at('created_at').notNull().defaultNow(),
});

export const rooms = pgTable('rooms', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  createdAt: at('created_at').notNull().defaultNow(),
});

export const roomMembers = pgTable(
  'room_members',
  {
    roomId: uuid('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    joinedAt: at('joined_at').notNull().defaultNow(),
  },
  (table) => [
    // Leads with the room: "is this user a member of this room?" is one index lookup.
    primaryKey({ columns: [table.roomId, table.userId] }),
    // For "the rooms of this user".
    index('room_members_user_id_idx').on(table.userId),
  ],
);

export const messages = pgTable(
  'messages',
  {
    // From a sequence, not a UUID: ids grow with time, so "before id X" is a page of history.
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    roomId: uuid('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    authorId: uuid('author_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    body: text('body').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  // Serves the history query: one room's messages, newest first, from any id.
  (table) => [index('messages_room_id_id_idx').on(table.roomId, table.id)],
);

// What @nestjs/authentication keeps for refresh tokens, stored by their SHA-256.
export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: text('id').primaryKey(),
    familyId: text('family_id').notNull(),
    userId: text('user_id').notNull(),
    createdAt: at('created_at').notNull(),
    expiresAt: at('expires_at').notNull(),
    familyExpiresAt: at('family_expires_at').notNull(),
    usedAt: at('used_at'),
    // A family is revoked when any of its tokens is.
    revoked: boolean('revoked').notNull().default(false),
    claims: jsonb('claims').$type<Record<string, unknown>>(),
  },
  (table) => [
    index('refresh_tokens_family_id_idx').on(table.familyId),
    index('refresh_tokens_user_id_idx').on(table.userId),
    index('refresh_tokens_family_expires_at_idx').on(table.familyExpiresAt),
  ],
);

export type Room = typeof rooms.$inferSelect;
export type Message = typeof messages.$inferSelect;
```

- **Anggota ruang adalah sebuah tabel dengan key ruang dan pengguna.** Setiap pesan memeriksanya, sehingga pemeriksaan cukup satu pencarian pada *primary key* yang diawali kolom ruang. Indeks kedua melayani query "ruang milik pengguna ini".
- **ID pesan berasal dari sequence**, bukan `gen_random_uuid()`. Nilainya bertambah seiring pesan disimpan, sehingga "pesan sebelum id 120" merupakan halaman yang terdefinisi dengan jelas, dan mengurutkan berdasarkan id sama dengan mengurutkan berdasarkan urutan penyimpanan di basis data. UUID tidak berurutan seperti itu.
- **`(room_id, id)` diindeks bersama.** Query riwayat membaca pesan satu ruang mulai dari id tertentu ke bawah, yang merupakan pemindaian indeks tersebut, seberapa pun panjangnya riwayat ruang.

Hasilkan migrasi dan terapkan (lihat [Migrasi](/data/drizzle#migrasi)):

```bash
$ npx drizzle-kit generate --name=chat
$ npx drizzle-kit migrate
```

#### Kelola ruang dan anggota

Berikut schema untuk semua yang dikirim klien, baik melalui REST maupun socket:

```typescript
@@filename(src/chat/chat.schemas)
import { z } from 'zod';

// Over REST

export const createRoomSchema = z.object({
  name: z.string().trim().min(1).max(100),
});
export type CreateRoomDto = z.infer<typeof createRoomSchema>;

export const addMemberSchema = z.object({
  email: z.email(),
});
export type AddMemberDto = z.infer<typeof addMemberSchema>;

export const historyQuerySchema = z.object({
  // The oldest message id the client has; omit it for the newest page.
  before: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type HistoryQuery = z.infer<typeof historyQuerySchema>;

// Over the socket

export const roomRefSchema = z.object({
  roomId: z.uuid(),
});
export type RoomRef = z.infer<typeof roomRefSchema>;

export const sendMessageSchema = z.object({
  roomId: z.uuid(),
  body: z.string().trim().min(1).max(4_000),
});
export type SendMessageDto = z.infer<typeof sendMessageSchema>;
```

Setiap anggota ruang dapat menambahkan pengguna lain ke dalamnya melalui email, dan setiap anggota dapat keluar. Service menerima id pengguna yang masuk sebagai argumen pertama, sama seperti service notes di tutorial JWT:

```typescript
@@filename(src/chat/rooms.service)
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { roomMembers, rooms, users, type Room } from '../database/schema.js';

@Injectable()
export class RoomsService {
  constructor(@InjectDrizzle() private readonly db: NodePgDatabase) {}

  /** Creates a room with its creator as the first member. */
  create(userId: string, name: string): Promise<Room> {
    return this.db.transaction(async (tx) => {
      const [room] = await tx.insert(rooms).values({ name }).returning();
      await tx.insert(roomMembers).values({ roomId: room.id, userId });
      return room;
    });
  }

  findMine(userId: string): Promise<Room[]> {
    return this.db
      .select({ id: rooms.id, name: rooms.name, createdAt: rooms.createdAt })
      .from(rooms)
      .innerJoin(roomMembers, eq(roomMembers.roomId, rooms.id))
      .where(eq(roomMembers.userId, userId))
      .orderBy(asc(rooms.name), asc(rooms.id));
  }

  /** A member adds another user, by email. Adding a member twice changes nothing. */
  async addMember(userId: string, roomId: string, email: string): Promise<void> {
    // One statement: the caller must be a member, and the user must exist.
    const added = await this.db
      .insert(roomMembers)
      .select((qb) =>
        qb
          .select({ roomId: roomMembers.roomId, userId: users.id })
          .from(roomMembers)
          .innerJoin(users, eq(users.email, normalize(email)))
          .where(this.membership(userId, roomId)),
      )
      .onConflictDoNothing()
      .returning({ userId: roomMembers.userId });
    if (added.length === 0) {
      // Not added: find out why, for the status code.
      await this.assertMember(userId, roomId);
      const [user] = await this.db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, normalize(email)));
      if (!user) {
        throw new NotFoundException('User not found');
      }
      // Otherwise, they were a member already.
    }
  }

  async leave(userId: string, roomId: string): Promise<void> {
    const left = await this.db
      .delete(roomMembers)
      .where(this.membership(userId, roomId))
      .returning({ userId: roomMembers.userId });
    if (left.length === 0) {
      notFound();
    }
  }

  /** 404 unless the user is a member: other people's rooms are as missing as rooms that don't exist. */
  async assertMember(userId: string, roomId: string): Promise<void> {
    const [member] = await this.db
      .select({ one: sql`1` })
      .from(roomMembers)
      .where(this.membership(userId, roomId));
    if (!member) {
      notFound();
    }
  }

  private membership(userId: string, roomId: string) {
    return and(eq(roomMembers.roomId, roomId), eq(roomMembers.userId, userId));
  }
}

function notFound(): never {
  throw new NotFoundException('Room not found');
}

const normalize = (email: string) => email.trim().normalize('NFC').toLowerCase();
```

- **Menambahkan anggota adalah satu `INSERT ... SELECT`.** Baris yang disisipkan berasal dari keanggotaan pemanggil sendiri, digabung dengan pengguna yang dirujuk email. Ketika pemanggil bukan anggota, atau pengguna tersebut tidak ada, `SELECT` tidak menemukan apa pun dan tidak ada yang disisipkan, sehingga tidak ada jeda antara pemeriksaan dan penulisan saat jawabannya bisa berubah. `ON CONFLICT DO NOTHING` menjadikan penambahan orang yang sama dua kali sebagai *no-op* alih-alih galat 500.
- **Hanya penyisipan yang gagal yang membayar biaya pencarian kedua.** Saat tidak ada yang disisipkan, `addMember()` melakukan query lagi untuk menentukan kode status: 404 untuk ruang yang tidak diikuti pemanggil, 404 untuk email yang tidak dikenal, dan 204 saat pengguna sudah menjadi anggota.
- **Ruang milik orang lain menghasilkan 404**, jawaban yang sama dengan ruang yang tidak ada, sehingga ID ruang tidak bocor.
- **Keluar adalah `DELETE` dengan keanggotaan di dalam klausa `WHERE`-nya**, dan hasilnya menunjukkan apakah memang ada keanggotaan yang diakhiri.

#### Simpan dan telusuri halaman pesan

Pesan melalui service-nya sendiri. Pengiriman memeriksa keanggotaan, dan menyimpannya adalah pernyataan yang sama:

```typescript
@@filename(src/chat/messages.service)
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, desc, eq, lt, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { messages, roomMembers, type Message } from '../database/schema.js';
import type { HistoryQuery } from './chat.schemas.js';
import { RoomsService } from './rooms.service.js';

export interface MessagePage {
  /** Newest first. */
  messages: Message[];
  /** Pass as `before` for the next, older page; `null` on the oldest page. */
  nextBefore: number | null;
}

@Injectable()
export class MessagesService {
  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    private readonly roomsService: RoomsService,
  ) {}

  /** Stores a message, if its author is a member of the room. */
  async post(authorId: string, roomId: string, body: string): Promise<Message> {
    // The membership row is the source of the insert: a non-member's message,
    // or one sent the moment its author left, inserts nothing.
    const [message] = await this.db
      .insert(messages)
      .select((qb) =>
        qb
          .select({ roomId: roomMembers.roomId, authorId: roomMembers.userId, body: sql<string>`${body}`.as('body') })
          .from(roomMembers)
          .where(and(eq(roomMembers.roomId, roomId), eq(roomMembers.userId, authorId))),
      )
      .returning();
    if (!message) {
      throw new NotFoundException('Room not found');
    }
    return message;
  }

  /** A page of a room's history, older than `before`. */
  async history(userId: string, roomId: string, { before, limit }: HistoryQuery): Promise<MessagePage> {
    await this.roomsService.assertMember(userId, roomId);
    const rows = await this.db
      .select()
      .from(messages)
      .where(and(eq(messages.roomId, roomId), before ? lt(messages.id, before) : undefined))
      .orderBy(desc(messages.id))
      // One more than asked for: whether it comes back says if there's an older page.
      .limit(limit + 1);
    const page = rows.slice(0, limit);
    return { messages: page, nextBefore: rows.length > limit ? page[page.length - 1].id : null };
  }
}
```

- **Baris keanggotaan adalah sumber penyisipan.** `INSERT INTO messages ... SELECT ... FROM room_members WHERE room_id = $1 AND user_id = $2` menyisipkan satu baris untuk anggota dan tidak ada untuk selain anggota. Pengguna yang keluar dari ruang saat pesannya sedang dalam perjalanan akan mengirim sebelum `DELETE` di-*commit* atau tidak menyisipkan apa pun: tidak ada pemeriksaan yang sempat lolos sesaat lalu menjadi usang.
- **Riwayat berupa halaman *keyset*.** `WHERE room_id = $1 AND id < $before ORDER BY id DESC LIMIT n` dimulai dari pesan terlama yang dimiliki klien, lalu menelusuri indeks `(room_id, id)` dari sana. Penggunaan `OFFSET` akan membaca dan membuang setiap pesan yang lebih baru terlebih dahulu, serta bergeser satu setiap kali seseorang mengirim pesan saat pengguna menggulir ke belakang.
- **Query meminta satu baris lebih banyak dari ukuran halaman.** Ada tidaknya baris ekstra tersebut menentukan apakah masih ada halaman yang lebih lama, sehingga `nextBefore` bernilai `null` pada halaman terakhir alih-alih menunjuk ke halaman kosong.
- **Membaca riwayat memeriksa keanggotaan terlebih dahulu**, sebagai query terpisah. Ini operasi baca: tidak ada yang ditulis di antara pemeriksaan dan query yang perlu dibatalkan.

#### Tambahkan WebSocket gateway

Sebuah [gateway](/websockets/gateways) menangani pesan yang dikirim klien melalui socket. Tutorial ini menggunakan Socket.IO melalui `@nestjs/platform-socket.io`, alih-alih library `ws`:

- **Access token dikirim di dalam handshake.** Browser tidak dapat mengatur header `Authorization` pada koneksi WebSocket. Sebagai gantinya, klien Socket.IO mengirimkan token di dalam payload `auth` pada handshake-nya, dan `JwtBearerProvider` membacanya dari sana, sehingga gateway memverifikasi pengguna dengan token dan provider `JwtAuth` yang sama seperti route REST.
- **Ruangan (rooms) sudah bawaan.** Socket.IO menyimpan sekumpulan socket per ruangan, dan melakukan broadcast ke satu ruangan, yang merupakan kebutuhan ruang obrolan.
- **Konfirmasi penerimaan (acknowledgments) sudah bawaan.** Klien yang mengirim pesan mendapatkan balasan server untuk pesan tersebut, dalam hal ini pesan yang tersimpan beserta id-nya.
- **Skalabilitas diperluas dengan adapter**, sebagaimana dijelaskan dalam [Jalankan lebih dari satu instance](/tutorials/realtime-chat#jalankan-lebih-dari-satu-instance).

Dengan terpasangnya `@nestjs/platform-socket.io`, Nest melayani Socket.IO pada port server HTTP di bawah `/socket.io/`, termasuk dengan Node adapter. Tidak ada yang berubah di `main.ts`.

Daftar siapa yang sedang membuka suatu ruangan disimpan di memori per socket, sehingga pengguna dengan dua tab terbuka akan menjadi offline ketika mereka menutup tab kedua:

```typescript
@@filename(src/chat/presence.service)
import { Injectable } from '@nestjs/common';

/** Who has each room open, on this instance: room id, then socket id, then user id. */
@Injectable()
export class PresenceService {
  private readonly rooms = new Map<string, Map<string, string>>();

  /** Whether this is the user's first socket in the room. */
  add(roomId: string, socketId: string, userId: string): boolean {
    const sockets = this.rooms.get(roomId) ?? new Map<string, string>();
    this.rooms.set(roomId, sockets);
    const first = !this.has(sockets, userId);
    sockets.set(socketId, userId);
    return first;
  }

  /** Removes one socket. Returns its user if that was their last socket in the room. */
  remove(roomId: string, socketId: string): string | undefined {
    const sockets = this.rooms.get(roomId);
    const userId = sockets?.get(socketId);
    if (!sockets || !userId) {
      return undefined;
    }
    sockets.delete(socketId);
    this.prune(roomId, sockets);
    return this.has(sockets, userId) ? undefined : userId;
  }

  /** Removes every socket of a user. Returns whether they had one. */
  removeUser(roomId: string, userId: string): boolean {
    const sockets = this.rooms.get(roomId);
    if (!sockets || !this.has(sockets, userId)) {
      return false;
    }
    for (const [socketId, user] of sockets) {
      if (user === userId) {
        sockets.delete(socketId);
      }
    }
    this.prune(roomId, sockets);
    return true;
  }

  online(roomId: string): string[] {
    return [...new Set(this.rooms.get(roomId)?.values())];
  }

  private has(sockets: Map<string, string>, userId: string): boolean {
    return [...sockets.values()].includes(userId);
  }

  private prune(roomId: string, sockets: Map<string, string>) {
    if (sockets.size === 0) {
      this.rooms.delete(roomId);
    }
  }
}
```

Gateway-nya:

```typescript
@@filename(src/chat/chat.gateway)
import { UseFilters } from '@nestjs/common';
import { CurrentUser, WsAuthenticator, type JwtClaims } from '@nestjs/authentication';
import { Throttle, seconds } from '@nestjs/throttler';
import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
  type OnGatewayConnection,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import type { User } from '../users/user.js';
import { ChatExceptionFilter } from './chat-exception.filter.js';
import { roomRefSchema, sendMessageSchema, type RoomRef, type SendMessageDto } from './chat.schemas.js';
import { MessagesService } from './messages.service.js';
import { PresenceService } from './presence.service.js';
import { RoomsService } from './rooms.service.js';

/** The socket.io room of a chat room: its open sockets, which receive its messages. */
const roomChannel = (roomId: string) => `room:${roomId}`;
/** Every socket of one user, on every instance. */
const userChannel = (userId: string) => `user:${userId}`;

@UseFilters(new ChatExceptionFilter())
@WebSocketGateway()
export class ChatGateway implements OnGatewayConnection {
  @WebSocketServer()
  private readonly server: Server;

  constructor(
    private readonly wsAuthenticator: WsAuthenticator,
    private readonly roomsService: RoomsService,
    private readonly messagesService: MessagesService,
    private readonly presence: PresenceService,
  ) {}

  async handleConnection(client: Socket) {
    // Registered first: socket.io empties `client.rooms` before "disconnect".
    client.on('disconnecting', () => this.closeRooms(client));
    // Closes the connection (and returns null) unless the handshake carries a valid access token.
    const auth = await this.wsAuthenticator.authenticateConnection(client);
    if (!auth) {
      return;
    }
    const { id } = auth.user as User;
    client.data.userId = id;
    await client.join(userChannel(id));
    // A connection lasts as long as its access token. The client then
    // reconnects with a fresh one, as it would send one with a request.
    const { exp } = auth.session as JwtClaims;
    if (exp) {
      const expiry = setTimeout(() => client.disconnect(true), exp * 1000 - Date.now());
      client.on('disconnect', () => clearTimeout(expiry));
    }
  }

  /** Opens a room: the socket receives its messages, typing and presence. */
  @SubscribeMessage('join')
  async join(
    @CurrentUser('id') userId: string,
    @ConnectedSocket() client: Socket,
    @MessageBody({ schema: roomRefSchema }) { roomId }: RoomRef,
  ) {
    await this.roomsService.assertMember(userId, roomId);
    await client.join(roomChannel(roomId));
    if (this.presence.add(roomId, client.id, userId)) {
      client.to(roomChannel(roomId)).emit('presence', { roomId, userId, online: true });
    }
    return { roomId, online: this.presence.online(roomId) };
  }

  /** Closes a room on this socket. The user stays a member. */
  @SubscribeMessage('leave')
  async leave(@ConnectedSocket() client: Socket, @MessageBody({ schema: roomRefSchema }) { roomId }: RoomRef) {
    await client.leave(roomChannel(roomId));
    this.wentAway(roomId, this.presence.remove(roomId, client.id));
    return { roomId };
  }

  @Throttle({ default: { limit: 10, ttl: seconds(10) } })
  @SubscribeMessage('message')
  async message(
    @CurrentUser('id') userId: string,
    @ConnectedSocket() client: Socket,
    @MessageBody({ schema: sendMessageSchema }) { roomId, body }: SendMessageDto,
  ) {
    // Stored first, then broadcast: nobody sees a message that a restart could lose.
    const message = await this.messagesService.post(userId, roomId, body);
    client.to(roomChannel(roomId)).emit('message', message);
    // The acknowledgment: the sender learns the message's id.
    return message;
  }

  @SubscribeMessage('typing')
  typing(
    @CurrentUser('id') userId: string,
    @ConnectedSocket() client: Socket,
    @MessageBody({ schema: roomRefSchema }) { roomId }: RoomRef,
  ) {
    // Only from a socket that opened the room, which checked the membership.
    if (client.rooms.has(roomChannel(roomId))) {
      client.to(roomChannel(roomId)).emit('typing', { roomId, userId });
    }
  }

  /** After a user leaves a room over REST: their open sockets stop receiving it. */
  removeFromRoom(roomId: string, userId: string) {
    this.server.in(userChannel(userId)).socketsLeave(roomChannel(roomId));
    if (this.presence.removeUser(roomId, userId)) {
      this.wentAway(roomId, userId);
    }
  }

  private closeRooms(client: Socket) {
    for (const channel of client.rooms) {
      if (channel.startsWith('room:')) {
        const roomId = channel.slice('room:'.length);
        this.wentAway(roomId, this.presence.remove(roomId, client.id));
      }
    }
  }

  private wentAway(roomId: string, userId: string | undefined) {
    if (userId) {
      this.server.to(roomChannel(roomId)).emit('presence', { roomId, userId, online: false });
    }
  }
}
```

- **Handshake diautentikasi dengan `WsAuthenticator`.** Nest tidak menjalankan guard pada `handleConnection()`. `authenticateConnection()` menjalankan credential provider yang sama seperti guard, dan memutuskan koneksi socket tanpa access token yang valid. Lihat [GraphQL dan WebSockets](/security/authentication#graphql-dan-websockets). Klien melihat event `connect`, lalu `disconnect` dengan alasan `io server disconnect`.
- **Setiap pesan diautentikasi kembali.** Guard autentikasi global berjalan untuk setiap handler `@SubscribeMessage()`, seperti halnya untuk setiap route, dan `@CurrentUser('id')` membaca pengguna dari pesan tersebut. Nest tidak menunggu `handleConnection()` selesai sebelum menangani pesan dari socket, sehingga handshake bukan satu-satunya gerbang pengaman: guard-lah gerbang utamanya.
- **Koneksi bertahan selama access token-nya masih berlaku.** Token diperiksa satu kali saat handshake, dan sebuah socket dapat tetap terbuka selama berhari-hari. Sebuah timer memutuskan koneksinya saat `exp` token terlewati, dan klien menyambung ulang dengan token baru, seperti ditunjukkan di [Coba sekarang](/tutorials/realtime-chat#coba-sekarang). Tanpanya, socket yang token-nya kedaluwarsa akan menerima 401 untuk setiap pesan yang dikirim, dan terus menerima pesan ruangan selama socket tetap terbuka.
- **Keanggotaan diperiksa pada setiap pesan, bukan hanya pada `join`.** `join` memeriksanya sebelum socket masuk ke channel ruangan, sehingga hanya anggota yang menerima pesan ruangan. Namun klien dapat mengirim `message` ke id ruangan mana pun, baik sudah bergabung maupun belum, sehingga `post()` memeriksanya lagi di dalam pernyataan yang menyimpan pesan.
- **Pesan disimpan terlebih dahulu, lalu di-broadcast.** Jika proses mati di antara keduanya, pesan sudah ada di riwayat, tempat setiap klien akan menemukannya saat menyambung ulang. Urutan sebaliknya akan menampilkan pesan ke ruangan yang bisa hilang saat restart.
- **Pengirim mendapat acknowledgment; semua orang lain mendapat broadcast.** `client.to(channel)` menjangkau setiap socket di ruangan kecuali milik pengirim, termasuk tab lain milik pengirim. Keduanya membawa pesan yang sama beserta id-nya.
- **Status mengetik diteruskan, tidak disimpan.** Event mengetik tidak lagi bernilai beberapa detik kemudian, sehingga tidak pernah mencapai database. Event ini hanya diteruskan dari socket yang telah bergabung ke ruangan dan lolos pemeriksaan keanggotaan.
- **Keluar melalui REST mengeluarkan seluruh socket pengguna dari ruangan.** Setiap socket bergabung ke channel milik penggunanya saat koneksi dibuat, sehingga `removeFromRoom()` dapat menjangkau semua socket pengguna, dan dengan adapter, di setiap instance.

Exception filter WebSocket milik Nest hanya mengirimkan pesan dari `WsException` ke klien. Selain itu akan sampai ke klien sebagai "Internal server error": `NotFoundException` yang dilempar service untuk route REST, dan `BadRequestException` dari validation pipe. Sebuah `WsException` yang membawa objek, seperti 401 dari guard autentikasi, dikirim tanpa `cause` yang menyebutkan pesan mana yang dijawabnya. Filter pada gateway memberikan bentuk yang sama untuk setiap penolakan (lihat [Exception filter](/websockets/exception-filters)):

```typescript
@@filename(src/chat/chat-exception.filter)
import { type ArgumentsHost, Catch, HttpException } from '@nestjs/common';
import { BaseWsExceptionFilter, WsException } from '@nestjs/websockets';

/**
 * Sends each refusal to the client as an "exception" event with its status code, its message,
 * and the event and payload it refuses, so the client can tell which message failed.
 */
@Catch(HttpException, WsException)
export class ChatExceptionFilter extends BaseWsExceptionFilter {
  catch(exception: HttpException | WsException, host: ArgumentsHost) {
    const ws = host.switchToWs();
    const cause = { pattern: ws.getPattern(), data: ws.getData() };
    super.catch(new WsException({ status: 'error', ...bodyOf(exception), cause }), host);
  }
}

function bodyOf(exception: HttpException | WsException): object {
  if (exception instanceof WsException) {
    const error = exception.getError();
    return typeof error === 'string' ? { message: error } : error;
  }
  // The services' exceptions, and the validation pipe's, which the client
  // would otherwise get as "Internal server error".
  const response = exception.getResponse();
  return typeof response === 'string' ? { statusCode: exception.getStatus(), message: response } : response;
}
```

`StandardSchemaValidationPipe` global dari tutorial JWT memvalidasi `@MessageBody()` terhadap `schema`-nya, seperti memvalidasi `@Body()`, sehingga pesan yang tidak sesuai format tidak pernah mencapai handler. Pesan yang ditolak tidak mendapat acknowledgment. Sebagai gantinya, klien menerima event `exception`, yang `cause`-nya menyebutkan event dan payload yang ditolak:

```json
{
  "status": "error",
  "message": ["body: Too small: expected string to have >=1 characters"],
  "error": "Bad Request",
  "statusCode": 400,
  "cause": { "pattern": "message", "data": { "roomId": "5122632a-7885-4d6a-a7b8-8f03f54a4a98", "body": "   " } }
}
```

#### Ekspos ruangan dan riwayat melalui REST

Membuat ruangan, menambahkan anggota, dan membaca riwayat adalah request biasa, dan tetap berada di REST: operasi ini tidak memerlukan koneksi terbuka, serta tetap menggunakan validasi, rate limit, dan dokumen OpenAPI dari tutorial JWT.

```typescript
@@filename(src/chat/rooms.controller)
import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { z } from 'zod';
import { ChatGateway } from './chat.gateway.js';
import {
  addMemberSchema,
  createRoomSchema,
  historyQuerySchema,
  type AddMemberDto,
  type CreateRoomDto,
  type HistoryQuery,
} from './chat.schemas.js';
import { MessagesService } from './messages.service.js';
import { RoomsService } from './rooms.service.js';

const roomId = { schema: z.uuid() };

@Controller('rooms')
export class RoomsController {
  constructor(
    private readonly roomsService: RoomsService,
    private readonly messagesService: MessagesService,
    private readonly chatGateway: ChatGateway,
  ) {}

  @Post()
  create(@CurrentUser('id') userId: string, @Body({ schema: createRoomSchema }) { name }: CreateRoomDto) {
    return this.roomsService.create(userId, name);
  }

  @Get()
  findMine(@CurrentUser('id') userId: string) {
    return this.roomsService.findMine(userId);
  }

  @Post(':id/members')
  @HttpCode(204)
  addMember(
    @CurrentUser('id') userId: string,
    @Param('id', roomId) id: string,
    @Body({ schema: addMemberSchema }) { email }: AddMemberDto,
  ) {
    return this.roomsService.addMember(userId, id, email);
  }

  @Delete(':id/members/me')
  @HttpCode(204)
  async leave(@CurrentUser('id') userId: string, @Param('id', roomId) id: string) {
    await this.roomsService.leave(userId, id);
    this.chatGateway.removeFromRoom(id, userId);
  }

  @Get(':id/messages')
  history(
    @CurrentUser('id') userId: string,
    @Param('id', roomId) id: string,
    @Query({ schema: historyQuerySchema }) query: HistoryQuery,
  ) {
    return this.messagesService.history(userId, id, query);
  }
}
```

`POST /rooms/:id/members` dan `DELETE /rooms/:id/members/me` membalas dengan `204 No Content`: klien sudah mengetahui apa yang berubah. Tindakan keluar memanggil gateway, sehingga socket terbuka milik pengguna langsung berhenti menerima pesan dari ruangan tersebut, tidak menunggu sampai menyambung ulang nanti.

```typescript
@@filename(src/chat/chat.module)
import { Module } from '@nestjs/common';
import { ChatGateway } from './chat.gateway.js';
import { MessagesService } from './messages.service.js';
import { PresenceService } from './presence.service.js';
import { RoomsController } from './rooms.controller.js';
import { RoomsService } from './rooms.service.js';

@Module({
  controllers: [RoomsController],
  providers: [ChatGateway, RoomsService, MessagesService, PresenceService],
})
export class ChatModule {}
```

#### Batasi laju pesan (rate-limit)

`ThrottlerGuard` global dari tutorial JWT juga berjalan untuk pesan gateway, begitu pula throttler `default`-nya. Melalui WebSocket, "request" yang dihitung adalah socket, yang tidak memiliki `ip`, sehingga pesan setiap klien akan berbagi satu penghitung: satu pengguna yang berisik akan memblokir semua orang. Berikan throttler `default` sebuah tracker yang menghitung pesan gateway per pengguna. Bagian [WebSockets](/security/rate-limiting#websockets) pada bab rate-limiting melakukan ini dengan subclass dari guard; opsi `getTracker`, yang juga menerima `ExecutionContext` (lihat [Konfigurasi](/security/rate-limiting#konfigurasi)), melakukannya tanpa subclass:

```typescript
@@filename(src/chat/throttler-tracker)
import type { ExecutionContext } from '@nestjs/common';
import { normalizeIp } from '@nestjs/throttler';

/**
 * What the throttler counts by. Over WebSockets, `req` is the socket, which has no `ip`:
 * without this, every client's messages would share one counter.
 */
export function tracker(req: Record<string, any>, context: ExecutionContext): string {
  if (context.getType() === 'ws') {
    // The user that the handshake signed in, or the address until it has.
    return req.data.userId ?? normalizeIp(req.handshake.address);
  }
  return normalizeIp(req.ip);
}
```

`client.data.userId` diatur di `handleConnection()`, setelah handshake diautentikasi. Dengan tracker ini, setiap event gateway dihitung terhadap batas `default` 100 per menit per pengguna: termasuk `join`, `leave`, dan `typing`. `message` memiliki batas tersendiri yang lebih ketat, yakni 10 setiap 10 detik, dari `@Throttle()` pada handler-nya. Pesan ke-11 mendapat event `exception` dengan kode status 429, yang diteruskan oleh filter beserta pesan dari throttler.

Root module, dengan chat module dan tracker:

```typescript
@@filename(src/app.module)
import { Module, StandardSchemaValidationPipe } from '@nestjs/common';
import { APP_GUARD, APP_PIPE } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AuthenticationModule } from '@nestjs/authentication';
import { DrizzleModule } from '@nestjs/drizzle';
import { createObserveModule } from '@nestjs/observe';
import { ThrottlerGuard, ThrottlerModule, minutes, normalizeIp } from '@nestjs/throttler';
import { drizzle } from 'drizzle-orm/node-postgres';
import { accountEmail } from './auth/account-email.js';
import { AuthModule } from './auth/auth.module.js';
import { ChatModule } from './chat/chat.module.js';
import { tracker } from './chat/throttler-tracker.js';
import { envSchema, type Env } from './config.js';
import { HealthModule } from './health/health.module.js';
import { UsersModule } from './users/users.module.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
  imports: [
    // First, so it shuts down last and still sends what the other modules did.
    ObserveModule.forRoot({
      // Empty until `npx @nestjs/observe link` writes the key pair into .env: the SDK then sends nothing.
      appKey: process.env.OBSERVE_APP_KEY ?? '',
      appSecret: process.env.OBSERVE_APP_SECRET ?? '',
      serviceId: 'chat-api',
    }),
    ConfigModule.forRoot({ isGlobal: true, validationSchema: envSchema }),
    DrizzleModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        drizzle,
        connection: config.get('DATABASE_URL', { infer: true }),
      }),
    }),
    AuthenticationModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        accessToken: {
          key: config.get('JWT_SECRET', { infer: true }),
          issuer: 'chat-api',
          audience: 'chat-api',
          ttl: '15m',
        },
        refreshToken: { ttl: '30d', absoluteTtl: '90d' },
      }),
    }),
    ThrottlerModule.forRoot([
      // Per IP address on every route, and per user on the chat gateway.
      { name: 'default', ttl: minutes(1), limit: 100, getTracker: tracker },
      // Per email and IP address, wherever the request body names an account.
      {
        name: 'account',
        ttl: minutes(15),
        limit: 5,
        skipIf: (context) => !accountEmail(context.switchToHttp().getRequest()),
        getTracker: (req) => `${accountEmail(req)}|${normalizeIp(req.ip)}`,
      },
    ]),
    UsersModule,
    AuthModule,
    ChatModule,
    HealthModule,
  ],
  providers: [
    { provide: APP_PIPE, useClass: StandardSchemaValidationPipe },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule {}
```

#### Jalankan lebih dari satu instance

Semua hal di atas berjalan pada satu instance. Pada beberapa instance di belakang load balancer, tiga hal berikut bersifat per proses dan tidak lagi memadai:

- **Broadcast.** `client.to(channel).emit()` hanya menjangkau socket yang terhubung ke instance ini. Sebuah [Redis adapter](/websockets/adapter#memperluas-socketio) membagikan broadcast dan `socketsLeave()` antar-instance, sehingga `removeFromRoom()` menjangkau socket pengguna di mana pun mereka terhubung. Seperti peringatan di bab tersebut, Redis saja tidak cukup: klien Socket.IO memulai dengan HTTP long-polling, yang semua request-nya harus mencapai instance yang sama. Gunakan sticky sessions di load balancer, atau hubungkan dengan `transports: ['websocket']`, seperti yang dilakukan klien tutorial ini.
- **Kehadiran (presence).** `PresenceService` hanya mengetahui socket di instance-nya sendiri. Untuk menampilkan siapa yang online lintas instance, simpan peta yang sama di Redis dengan kedaluwarsa per instance agar socket dari instance yang crash menghilang, atau tanyakan setiap instance dengan `fetchSockets()` milik Socket.IO yang didukung oleh Redis adapter.
- **Rate limit.** Throttler menghitung di memori, sehingga setiap instance menghitung sendiri-sendiri. Gunakan [storage](/security/rate-limiting#penyimpanan) bersama seperti Redis.

Pesan itu sendiri tidak memerlukan apa pun: semuanya berada di PostgreSQL, dan setiap instance membaca riwayat yang sama.

#### Coba sekarang

Socket.IO menggunakan protokolnya sendiri di atas WebSocket, sehingga curl tidak dapat bergabung ke ruangan. Sebuah klien kecil di `scripts/` dapat melakukannya. Klien ini terhubung dengan access token, bergabung ke ruangan, mencetak apa yang dikirim server, dan mengirim setiap baris yang Anda ketik sebagai pesan:

```typescript
@@filename(scripts/chat)
// A terminal client for trying the chat: TOKEN=<access token> node scripts/chat.ts <room id>
import { createInterface } from 'node:readline';
import { io } from 'socket.io-client';

const roomId = process.argv[2];
const socket = io(process.env.CHAT_URL ?? 'http://localhost:3000', {
  // The access token, which JwtBearerProvider reads from the handshake.
  auth: { token: process.env.TOKEN },
  // Straight to a WebSocket, without long-polling first.
  transports: ['websocket'],
});

const print = (event: string) => (data: unknown) => console.log(event, JSON.stringify(data));

socket.on('connect', () => {
  // Rooms are opened per connection: open it again after every reconnect.
  socket.emit('join', { roomId }, print('joined'));
});
socket.on('message', print('message'));
socket.on('presence', print('presence'));
socket.on('typing', print('typing'));
socket.on('exception', print('exception'));
socket.on('disconnect', print('disconnect'));

// Each line is a message.
for await (const body of createInterface({ input: process.stdin })) {
  socket.emit('typing', { roomId });
  try {
    print('sent')(await socket.timeout(5000).emitWithAck('message', { roomId, body }));
  } catch {
    // Refused: the "exception" event says why.
  }
}
socket.close();
```

Node.js 22.18 dan yang lebih baru dapat menjalankan file TypeScript seperti ini secara langsung. Jalankan aplikasi:

```bash
$ npm run start
```

Daftarkan Ada dan Bob, serta Eve yang tidak akan berada di dalam ruangan. Ada membuat ruangan dan menambahkan Bob (token, id, dan timestamp dipersingkat di sini dan selanjutnya):

```bash
$ curl localhost:3000/auth/sign-up --json '{"email":"ada@example.com","password":"correct horse battery"}'
{"accessToken":"eyJhbGciOiJIUzI1NiIs...","refreshToken":"hpJMLcGsMXSATrZ2...","expiresIn":900}
$ ADA=eyJhbGciOiJIUzI1NiIs...
$ BOB=eyJhbGciOiJIUzI1NiIs...
$ EVE=eyJhbGciOiJIUzI1NiIs...
$ curl localhost:3000/rooms -H "Authorization: Bearer $ADA" --json '{"name":"general"}'
{"id":"5122632a-7885-4d6a-a7b8-8f03f54a4a98","name":"general","createdAt":"2026-11-19T22:08:55.613Z"}
$ ROOM=5122632a-7885-4d6a-a7b8-8f03f54a4a98
$ curl -i localhost:3000/rooms/$ROOM/members -H "Authorization: Bearer $ADA" --json '{"email":"bob@example.com"}'
HTTP/1.1 204 No Content
$ curl localhost:3000/rooms -H "Authorization: Bearer $BOB"
[{"id":"5122632a-7885-4d6a-a7b8-8f03f54a4a98","name":"general","createdAt":"2026-11-19T22:08:55.613Z"}]
```

Di terminal kedua, Bob membuka ruangan. Di terminal pertama, Ada juga membukanya, lalu mengetik pesan yang dibalas oleh Bob (baris tanpa nama event adalah apa yang masing-masing ketik):

Terminal Bob:

```bash
$ TOKEN=$BOB node scripts/chat.ts $ROOM
joined {"roomId":"5122632a-...","online":["7154be3b-..."]}
presence {"roomId":"5122632a-...","userId":"092e1b0b-...","online":true}
typing {"roomId":"5122632a-...","userId":"092e1b0b-..."}
message {"id":1,"roomId":"5122632a-...","authorId":"092e1b0b-...","body":"Hi Bob","createdAt":"2026-11-19T22:08:58.259Z"}
Hi Ada
sent {"id":2,"roomId":"5122632a-...","authorId":"7154be3b-...","body":"Hi Ada","createdAt":"2026-11-19T22:08:59.252Z"}
```

Terminal Ada:

```bash
$ TOKEN=$ADA node scripts/chat.ts $ROOM
joined {"roomId":"5122632a-...","online":["7154be3b-...","092e1b0b-..."]}
Hi Bob
sent {"id":1,"roomId":"5122632a-...","authorId":"092e1b0b-...","body":"Hi Bob","createdAt":"2026-11-19T22:08:58.259Z"}
typing {"roomId":"5122632a-...","userId":"7154be3b-..."}
message {"id":2,"roomId":"5122632a-...","authorId":"7154be3b-...","body":"Hi Ada","createdAt":"2026-11-19T22:08:59.252Z"}
```

Setiap pesan sampai ke sisi lain sebagai objek yang sama persis dengan yang diterima pengirimnya di acknowledgment, termasuk id-nya.

Eve bukan anggota. Ia dapat terhubung karena token-nya valid, tetapi tidak dapat membuka ruangan atau mengirim pesan ke dalamnya:

```bash
$ TOKEN=$EVE node scripts/chat.ts $ROOM
exception {"status":"error","message":"Room not found","error":"Not Found","statusCode":404,"cause":{"pattern":"join","data":{"roomId":"5122632a-..."}}}
Let me in
exception {"status":"error","message":"Room not found","error":"Not Found","statusCode":404,"cause":{"pattern":"message","data":{"roomId":"5122632a-...","body":"Let me in"}}}
```

Riwayat, satu pesan per halaman, terbaru lebih dahulu. `nextBefore` adalah `before` untuk halaman berikutnya, dan `null` pada halaman terakhir:

```bash
$ curl "localhost:3000/rooms/$ROOM/messages?limit=1" -H "Authorization: Bearer $ADA"
{"messages":[{"id":2,"roomId":"5122632a-...","authorId":"7154be3b-...","body":"Hi Ada","createdAt":"2026-11-19T22:08:59.252Z"}],"nextBefore":2}
$ curl "localhost:3000/rooms/$ROOM/messages?limit=1&before=2" -H "Authorization: Bearer $ADA"
{"messages":[{"id":1,"roomId":"5122632a-...","authorId":"092e1b0b-...","body":"Hi Bob","createdAt":"2026-11-19T22:08:58.259Z"}],"nextBefore":null}
$ curl "localhost:3000/rooms/$ROOM/messages?limit=1" -H "Authorization: Bearer $EVE"
{"message":"Room not found","error":"Not Found","statusCode":404}
```

Bob keluar dari ruangan melalui REST, sementara kliennya masih berjalan. Klien Ada melihatnya keluar, dan pesan berikutnya dari Bob ditolak oleh `INSERT ... SELECT` yang sama yang menyimpan pesan:

```bash
$ curl -i -X DELETE localhost:3000/rooms/$ROOM/members/me -H "Authorization: Bearer $BOB"
HTTP/1.1 204 No Content
```

Di terminal Ada:

```bash
presence {"roomId":"5122632a-...","userId":"7154be3b-...","online":false}
```

Di terminal Bob:

```bash
Still here?
exception {"status":"error","message":"Room not found","error":"Not Found","statusCode":404,"cause":{"pattern":"message","data":{"roomId":"5122632a-...","body":"Still here?"}}}
```

Klien sungguhan juga menangani berakhirnya koneksi: saat access token kedaluwarsa, server memutuskan koneksi socket, lalu klien memperbarui token melalui REST dan menyambung ulang. Dengan `auth` sebagai fungsi, Socket.IO meminta token sebelum setiap percobaan koneksi:

```typescript
const socket = io('https://chat.example.com', {
  // Called before every connection attempt, so a reconnect sends the current token.
  auth: (send) => send({ token: accessToken }),
  transports: ['websocket'],
});

socket.on('disconnect', async (reason) => {
  // The server ends the connection when its access token expires.
  if (reason === 'io server disconnect') {
    await refreshTokens(); // POST /auth/token/refresh, which sets accessToken
    socket.connect();
  }
});
```

Handler `connect` berjalan lagi setelah tersambung ulang, dan membuka kembali ruangan: sebuah ruangan diikuti per koneksi, bukan per pengguna. Pesan dapat tiba dalam urutan yang berbeda dari id-nya, sehingga klien menampilkannya terurut berdasarkan id, dan membuang pesan yang sudah dimiliki, seperti pesan yang diambil melalui riwayat lalu diterima secara langsung.

#### Uji aplikasi

Pengujian menjalankan aplikasi sungguhan pada port kosong dengan `app.listen(0)`, dan terhubung menggunakan `socket.io-client`, sebagaimana yang dilakukan browser. Database yang digunakan adalah PGlite, seperti pada pengujian tutorial JWT: jaminan chat berasal dari pernyataan tunggal, bukan dari bagaimana transaksi konkuren saling bertumpang tindih, sehingga satu koneksi mengujinya dengan akurat.

```typescript
@@filename(test/chat.e2e-spec)
import { createHmac } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { PasswordHasher } from '@nestjs/authentication';
import { getDrizzleToken } from '@nestjs/drizzle';
import { NodeAdapter, type NestNodeApplication } from '@nestjs/platform-node';
import { Test } from '@nestjs/testing';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { io, type Socket } from 'socket.io-client';
import { AppModule, ObserveInstrument } from '../src/app.module.js';

describe('Chat (e2e)', () => {
  const pglite = new PGlite(); // PostgreSQL in-process: no server to start
  let app: NestNodeApplication;
  let url: string;
  const sockets: Socket[] = [];

  beforeAll(async () => {
    const db = drizzle({ client: pglite });
    await migrate(db, { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
    // Instrumented as in main.ts, so NestJS Observe sees the gateway's handlers.
    const moduleRef = await Test.createTestingModule(
      { imports: [AppModule] },
      { instrument: ObserveInstrument },
    )
      .overrideProvider(getDrizzleToken())
      .useValue(db)
      // scrypt at the default cost takes 128 MiB and a few hundred ms per hash.
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .compile();
    app = moduleRef.createNestApplication<NestNodeApplication>(new NodeAdapter());
    // A real server on a free port: the sockets connect to it like any client.
    await app.listen(0);
    url = await app.getUrl();
  });

  afterEach(() => {
    for (const socket of sockets.splice(0)) {
      socket.disconnect();
    }
  });

  afterAll(async () => {
    await app.close();
    await pglite.close();
  });

  let clients = 0;

  /** Signs a user up, and returns their id, the headers of their requests, and their access token. */
  async function signUp(name: string) {
    const signedUp = await app.inject({
      method: 'POST',
      url: '/auth/sign-up',
      payload: { email: `${name}@example.com`, password: 'correct horse battery' },
      // Sign-up is rate-limited per IP address: each user signs up from their own.
      remoteAddress: `10.0.0.${++clients}`,
    });
    const { accessToken } = signedUp.json<{ accessToken: string }>();
    const headers = { authorization: `Bearer ${accessToken}` };
    const { id } = (await app.inject({ method: 'GET', url: '/me', headers })).json<{ id: string }>();
    return { id, headers, accessToken };
  }

  /** A room with its creator and the other users as members. */
  async function createRoom(creator: Awaited<ReturnType<typeof signUp>>, ...members: string[]) {
    const res = await app.inject({
      method: 'POST',
      url: '/rooms',
      headers: creator.headers,
      payload: { name: 'general' },
    });
    const { id } = res.json<{ id: string }>();
    for (const name of members) {
      const added = await app.inject({
        method: 'POST',
        url: `/rooms/${id}/members`,
        headers: creator.headers,
        payload: { email: `${name}@example.com` },
      });
      expect(added.statusCode).toBe(204);
    }
    return id;
  }

  /** An access token like the API's own, that expires within two seconds. */
  function shortLivedToken(sub: string) {
    const now = Math.floor(Date.now() / 1000);
    const encode = (part: object) => Buffer.from(JSON.stringify(part)).toString('base64url');
    const claims = { sub, iss: 'chat-api', aud: 'chat-api', iat: now, exp: now + 2 };
    const unsigned = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(claims)}`;
    return `${unsigned}.${createHmac('sha256', process.env.JWT_SECRET!).update(unsigned).digest('base64url')}`;
  }

  /** A socket.io client, as a browser would open it, with the access token in the handshake. */
  function open(token: string): Socket {
    const socket = io(url, { auth: { token }, transports: ['websocket'] });
    sockets.push(socket);
    return socket;
  }

  function connect(token: string): Promise<Socket> {
    const socket = open(token);
    return new Promise((resolve) => socket.on('connect', () => resolve(socket)));
  }

  /** The next `event` the socket receives. */
  function next<T = any>(socket: Socket, event: string): Promise<T> {
    return new Promise((resolve) => socket.once(event, resolve));
  }

  /** Sends a message and waits for the server's acknowledgment. */
  function send(socket: Socket, event: string, data: unknown) {
    return socket.timeout(2000).emitWithAck(event, data);
  }

  it('disconnects a client without a valid access token', async () => {
    const socket = open('not-a-token');
    expect(await next(socket, 'disconnect')).toBe('io server disconnect');
  });

  it('stores a message, then delivers it to the room', async () => {
    const ada = await signUp('ada');
    const bob = await signUp('bob');
    const roomId = await createRoom(ada, 'bob');
    const adaSocket = await connect(ada.accessToken);
    const bobSocket = await connect(bob.accessToken);
    await send(adaSocket, 'join', { roomId });
    const joined = await send(bobSocket, 'join', { roomId });
    expect(joined.online.sort()).toEqual([ada.id, bob.id].sort());

    const received = next(bobSocket, 'message');
    const ack = await send(adaSocket, 'message', { roomId, body: 'Hi Bob' });

    expect(await received).toEqual(ack);
    expect(ack).toMatchObject({ roomId, authorId: ada.id, body: 'Hi Bob' });
    const history = await app.inject({ method: 'GET', url: `/rooms/${roomId}/messages`, headers: bob.headers });
    expect(history.json().messages).toEqual([ack]);
  });

  it("refuses a non-member's message, and stores nothing", async () => {
    const carol = await signUp('carol');
    const eve = await signUp('eve');
    const roomId = await createRoom(carol);
    const eveSocket = await connect(eve.accessToken);

    const refused = next(eveSocket, 'exception');
    eveSocket.emit('message', { roomId, body: 'Let me in' });

    expect(await refused).toEqual({
      status: 'error',
      statusCode: 404,
      message: 'Room not found',
      error: 'Not Found',
      cause: { pattern: 'message', data: { roomId, body: 'Let me in' } },
    });
    const history = await app.inject({ method: 'GET', url: `/rooms/${roomId}/messages`, headers: carol.headers });
    expect(history.json().messages).toEqual([]);
    expect(
      (await app.inject({ method: 'GET', url: `/rooms/${roomId}/messages`, headers: eve.headers })).statusCode,
    ).toBe(404);
  });

  it('checks the membership on every message, not only on join', async () => {
    const dan = await signUp('dan');
    const fay = await signUp('fay');
    const roomId = await createRoom(dan, 'fay');
    const danSocket = await connect(dan.accessToken);
    const faySocket = await connect(fay.accessToken);
    await send(danSocket, 'join', { roomId });
    const cameOnline = next(danSocket, 'presence');
    await send(faySocket, 'join', { roomId });
    expect(await cameOnline).toEqual({ roomId, userId: fay.id, online: true });

    const wentOffline = next(danSocket, 'presence');
    const left = await app.inject({ method: 'DELETE', url: `/rooms/${roomId}/members/me`, headers: fay.headers });
    expect(left.statusCode).toBe(204);
    expect(await wentOffline).toEqual({ roomId, userId: fay.id, online: false });

    // Fay's socket is still connected, and still names the room.
    const refused = next(faySocket, 'exception');
    faySocket.emit('message', { roomId, body: 'Still here?' });
    expect(await refused).toMatchObject({ statusCode: 404 });

    // And it no longer receives the room's messages.
    const delivered: unknown[] = [];
    faySocket.on('message', (message) => delivered.push(message));
    await send(danSocket, 'message', { roomId, body: 'Bye Fay' });
    await send(faySocket, 'leave', { roomId }); // a round trip on Fay's connection
    expect(delivered).toEqual([]);
  });

  it('disconnects a client when its access token expires', async () => {
    const kim = await signUp('kim');
    const socket = open(shortLivedToken(kim.id));

    await next(socket, 'connect');
    expect(await next(socket, 'disconnect')).toBe('io server disconnect');
  });

  it('validates messages with the Zod schema', async () => {
    const gus = await signUp('gus');
    const roomId = await createRoom(gus);
    const socket = await connect(gus.accessToken);

    const refused = next(socket, 'exception');
    socket.emit('message', { roomId, body: '   ' });

    expect(await refused).toMatchObject({
      statusCode: 400,
      message: ['body: Too small: expected string to have >=1 characters'],
    });
  });

  it('pages through the history, newest first', async () => {
    const hal = await signUp('hal');
    const roomId = await createRoom(hal);
    const socket = await connect(hal.accessToken);
    const sent: number[] = [];
    for (const body of ['one', 'two', 'three', 'four', 'five']) {
      sent.push((await send(socket, 'message', { roomId, body })).id);
    }

    const ids: number[] = [];
    let before: number | null | undefined;
    do {
      const query = before ? `?limit=2&before=${before}` : '?limit=2';
      const page = await app.inject({ method: 'GET', url: `/rooms/${roomId}/messages${query}`, headers: hal.headers });
      const { messages, nextBefore } = page.json<{ messages: { id: number }[]; nextBefore: number | null }>();
      ids.push(...messages.map((message) => message.id));
      before = nextBefore;
    } while (before);

    expect(ids).toEqual(sent.reverse());
  });

  it('limits how fast each user sends messages', async () => {
    const ivy = await signUp('ivy');
    const jon = await signUp('jon');
    const roomId = await createRoom(ivy, 'jon');
    const ivySocket = await connect(ivy.accessToken);
    const jonSocket = await connect(jon.accessToken);

    const refused = next(ivySocket, 'exception');
    for (let i = 1; i <= 11; i++) {
      ivySocket.emit('message', { roomId, body: `Message ${i}` });
    }

    expect(await refused).toMatchObject({ statusCode: 429 });
    // Another user's messages are counted separately.
    expect(await send(jonSocket, 'message', { roomId, body: 'Hello' })).toMatchObject({ body: 'Hello' });
  });
});
```

- `createTestingModule()` menerima opsi `instrument` (di `@nestjs/testing` 12.6.3 dan yang lebih baru), seperti `NestFactory.create()` di `main.ts`. Tanpanya, handler gateway berjalan tanpa instrumentasi, dan NestJS Observe mencatat error untuk setiap event yang tidak dapat dilacaknya.
- `open()` mengembalikan socket sebelum terhubung, sehingga pengujian pertama mendengarkan `disconnect` sejak awal. Socket yang ditolak server dapat menerima `disconnect`-nya sebelum kode setelah `await` pada `connect` dijalankan.
- `send()` mengatur batas waktu (timeout) pada acknowledgment. Pesan yang ditolak tidak pernah mendapatkannya, sehingga tanpa timeout, pengujian yang mengharapkan acknowledgment akan menggantung alih-alih gagal.
- `shortLivedToken()` menandatangani token dengan cara yang sama seperti opsi `accessToken` API (HS256, issuer dan audience `chat-api`, `JWT_SECRET` pengujian), yang kedaluwarsa dalam dua detik sejak handshake.

Jalankan pengujian tersebut bersama pengujian refresh-token store tutorial JWT, menggunakan database tersendiri:

```bash
$ docker exec chat-db psql -U postgres -c "CREATE DATABASE chat_test"
$ TEST_DATABASE_URL=postgres://postgres:chat@localhost:5432/chat_test npm run test:e2e

 Test Files  2 passed (2)
      Tests  13 passed (13)
```

Jika pesan disimpan dengan `insert(messages).values()` biasa alih-alih `INSERT ... SELECT`, dua pengujian akan gagal: pesan dari bukan anggota tersimpan dan di-broadcast, begitu pula pesan dari pengguna yang telah keluar. Jika tracker throttler dihapus, pengujian rate-limit akan gagal: pesan pertama Jon ditolak karena Ivy telah menghabiskan penghitung yang mereka bagi bersama.

#### Daftar periksa produksi

Semua hal dalam [daftar periksa](/tutorials/rest-api-jwt-authentication#daftar-periksa-production) tutorial JWT berlaku. Khusus untuk obrolan:

- **Rencanakan beberapa instance sebelum Anda membutuhkannya.** Adapter Redis, presence bersama, dan penyimpanan throttler bersama, dari [Menjalankan lebih dari satu instance](/tutorials/realtime-chat#jalankan-lebih-dari-satu-instance), lebih mudah ditambahkan sebelum instance kedua daripada sesudahnya.
- **Perkirakan setiap klien akan terhubung kembali saat deploy.** Hook shutdown aktif, sehingga `SIGTERM` saat deploy menutup koneksi yang terbuka bersama aplikasi. Klien melihat `transport close`, bukan `io server disconnect`, dan Socket.IO menghubungkannya kembali secara otomatis ke instance yang masih berjalan, tempat mereka membuka ruang obrolan kembali. Sesuaikan ukuran instance untuk lonjakan handshake tersebut.
- **Akhiri sendiri koneksi pengguna yang diblokir atau dihapus.** Guard menolak pesan berikutnya dari mereka, tetapi socket yang terbuka tetap menerima pesan dari ruangnya hingga access token kedaluwarsa, hingga 15 menit kemudian. Putuskan socket di saluran pengguna, seperti cara `removeFromRoom()` mengosongkannya dari sebuah ruang.
- **Batasi apa yang dapat dikirim satu klien.** Schema Zod membatasi pesan hingga 4.000 karakter, dan throttler membatasi lajunya. `IoAdapter` juga membatasi berapa banyak pesan dari satu klien yang ditangani secara bersamaan (lihat [Batasan](/websockets/adapter#batas)).
- **Izinkan origin aplikasi web jika menggunakan long-polling.** Koneksi WebSocket tidak tunduk pada CORS, tetapi request long-polling Socket.IO tunduk: berikan opsi `cors` dengan origin aplikasi web Anda ke `@WebSocketGateway()` jika klien tidak terhubung dengan `transports: ['websocket']`.
- **Pastikan query riwayat tetap menggunakan indeksnya.** `messages_room_id_id_idx` melayani setiap halaman. Riwayat yang memfilter berdasarkan hal lain, seperti penulis atau pencarian, membutuhkan indeksnya sendiri, atau search engine.
- **Berikan pasangan kunci Observe tersendiri untuk produksi**, dari halaman **API Keys** proyek, sebagai `OBSERVE_APP_KEY` dan `OBSERVE_APP_SECRET` di lingkungan platform: `start:prod` tidak memuat `.env`. [NestJS Observe](/observability/overview) kemudian melaporkan setiap pesan yang ditangani oleh `@SubscribeMessage()` sebagai request dengan protokol `ws`, di bawah operation id berupa class gateway dan pattern-nya, seperti `ChatGateway:message`. Koneksi dan pemutusan koneksi tidak dilaporkan (lihat [Gateway WebSocket](/observability/sdk#gateway-websocket)).

#### Langkah selanjutnya

- Beri tahu anggota yang tidak terhubung, melalui email atau push, di luar request: [Mail](/application/mail) dan [Queues](/application/queues).
- Berikan pemilik dan moderator pada ruang obrolan, dengan izin yang diperiksa per ruang: [Authorization](/security/authorization).
- Bagikan siaran antar instance: [Adapters](/websockets/adapter#memperluas-socketio).
- Lihat halaman riwayat yang lambat dan pesan yang ditolak di produksi: [Observability](/observability/overview).
- Bangun backend e-commerce di atas fondasi yang sama: [Membangun backend e-commerce](/tutorials/ecommerce-backend).
