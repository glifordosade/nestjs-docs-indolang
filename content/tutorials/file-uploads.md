### Membangun layanan unggah berkas di Node.js

Bangun layanan unggah berkas di Node.js dengan NestJS: unggahan streaming dengan pemeriksaan tipe dan ukuran, penyimpanan S3, kuota per pengguna, dan tautan unduhan yang kedaluwarsa.

Pengguna mengunggah gambar dan dokumen PDF, mengunduhnya melalui API atau melalui tautan yang kedaluwarsa setelah lima menit, dan menghapusnya, masing-masing pengguna dalam kuota penyimpanan mereka sendiri. Mengunggah berkas tampak seperti satu baris kode, dan sebagian besar masalah terjadi di sekitarnya: berkas yang mengaku sebagai PNG padahal halaman HTML, unggahan 2 GB yang ditahan di memori, dua unggahan yang sama-sama muat di megabyte kosong terakhir, dan byte yang tersisa di disk tanpa ada yang merujuknya. Tutorial ini menangani setiap masalah tersebut, dengan kode yang sama di folder laptop maupun di S3.

Di akhir tutorial, API akan:

- Mengalirkan setiap unggahan langsung ke penyimpanan dengan [`@nestjs/storage`](/application/file-storage), setelah memeriksa tipenya dari byte pertamanya dan sambil menghitung ukurannya, sehingga tidak ada yang di-buffer di memori atau ditulis ke berkas sementara.
- Menyimpan berkas di folder lokal saat pengembangan dan di S3, R2, atau MinIO di produksi, hanya melalui konfigurasi.
- Mencatat setiap berkas di PostgreSQL, di mana hanya pemiliknya yang dapat melihatnya.
- Membatasi setiap pengguna pada kuota penyimpanan dengan satu `UPDATE` bersyarat, sehingga unggahan yang berjalan bersamaan tidak dapat melebihinya.
- Mengalirkan unduhan dengan `Content-Type` dan `Content-Disposition` yang tepat, serta memberikan tautan bertanda tangan yang kedaluwarsa setelah lima menit.
- Menghapus baris berkas sebelum byte-nya, sehingga baris tidak pernah merujuk pada berkas yang hilang.

Ini dimulai dari API pada [Membangun REST API dengan autentikasi JWT](/tutorials/rest-api-jwt-authentication), yang memasukkan pengguna dengan access dan refresh token, memvalidasi request dengan Zod, dan menyimpan datanya di PostgreSQL melalui Drizzle. Tutorial ini tidak menjelaskan ulang bagian-bagian tersebut.

Berikut adalah endpoint-endpointnya, beserta bagian yang menambahkan masing-masing:

| Endpoint | Bagian |
| --- | --- |
| `POST /auth/sign-up`, `POST /auth/token`, `POST /auth/token/refresh`, `POST /auth/token/revoke`, `GET /me`, `GET /health/live`, `GET /health/ready` | [Mulai dari API JWT](/tutorials/file-uploads#mulai-dari-api-jwt) |
| `POST /files`, `GET /files`, `GET /files/:id` | [Terima unggahan](/tutorials/file-uploads#menerima-unggahan) |
| `GET /me/storage` | [Tetap dalam kuota](/tutorials/file-uploads#tetap-dalam-batas-kuota) |
| `GET /files/:id/content`, `GET /files/:id/link`, `GET /downloads` | [Unduh berkas](/tutorials/file-uploads#mengunduh-berkas) |
| `DELETE /files/:id` | [Hapus berkas](/tutorials/file-uploads#menghapus-file) |

> info **Petunjuk** Aplikasi yang sudah selesai tersedia di GitHub sebagai [nestjs/example-file-uploads](https://github.com/nestjs/example-file-uploads), lengkap dengan pengujian dan alur kerja CI-nya.

#### Mulai dari API JWT

Buat proyek, dan instal semua yang digunakan tutorial ini. Ini adalah package dari tutorial JWT ditambah `@nestjs/storage`:

```bash
$ npm i -g @nestjs/cli
$ nest new files-api --minimal
$ cd files-api
$ npm uninstall @nestjs/platform-express @types/express
$ npm i --save @nestjs/platform-node zod @nestjs/config @nestjs/drizzle drizzle-orm@rc pg @nestjs/authentication @nestjs/storage @nestjs/throttler @nestjs/swagger @nestjs/terminus
$ npm i --save-dev drizzle-kit@rc @types/pg @nestjs/testing vitest vite
```

Kemudian ambil berkas-berkas ini dari [tutorial JWT yang sudah selesai](/tutorials/rest-api-jwt-authentication#proses-masuk-pengguna-dengan-jwt), apa adanya:

- `src/main.ts` dan `drizzle.config.ts`
- semua yang ada di bawah `src/auth/`, `src/users/`, dan `src/health/`
- `test/refresh-token.store.e2e-spec.ts`

Biarkan `src/notes/` dan folder `drizzle/` dari tutorial JWT: migrasi pertama aplikasi ini berasal dari schema-nya sendiri, di bagian berikutnya. Ganti nama catatan menjadi berkas di tempat yang disebutkan: `realm` di `JwtAuth` (`'files'`) dan judul dokumen OpenAPI di `main.ts`. `src/config.ts`, `src/app.module.ts`, dan `vitest.config.e2e.ts` berubah dalam tutorial ini, dan ditampilkan secara lengkap di bawah. Tambahkan skrip pengujian ke `package.json`:

```json
"test:e2e": "vitest run --config ./vitest.config.e2e.ts"
```

Terakhir, tambahkan URL basis data dan `JWT_SECRET` ke `.env`, seperti pada tutorial JWT, dengan basis data milik aplikasi sendiri:

```bash
$ docker run -d --name files-db -e POSTGRES_PASSWORD=files -e POSTGRES_DB=files -p 5432:5432 postgres:17
```

URL-nya dimasukkan ke `.env`, di sebelah secret penandatanganan:

```bash
DATABASE_URL=postgres://postgres:files@localhost:5432/files
# Generate with: openssl rand -base64 32
JWT_SECRET=
```

Aplikasi ini menggunakan multer melalui interceptor unggahan dari `@nestjs/platform-node`, yang bergantung padanya, sehingga tidak ada lagi yang perlu diinstal. Aplikasi ini juga tidak memerlukan `@types/multer`: tipe berkas yang diunggah berasal dari `@nestjs/storage`.

#### Merancang schema

Seluruh schema berada dalam satu berkas. Refresh token diambil dari tutorial JWT. Pengguna mendapatkan dua kolom baru, dan sebuah tabel mencatat berkas-berkas tersebut:

```typescript
@@filename(src/database/schema)
import { sql } from 'drizzle-orm';
import { bigint, boolean, check, index, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

const at = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
// Byte counts: a 32-bit integer stops at 2 GiB.
const bytes = (name: string) => bigint(name, { mode: 'number' });

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull().unique(),
    passwordHash: text('password_hash').notNull(),
    // What the user's files take up, and how much they may store: 100 MiB unless changed.
    storageUsed: bytes('storage_used').notNull().default(0),
    storageQuota: bytes('storage_quota')
      .notNull()
      .default(100 * 1024 * 1024),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (table) => [check('users_storage_used_not_negative', sql`${table.storageUsed} >= 0`)],
);

export const files = pgTable(
  'files',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    // Where the bytes are on the disk. The server picks it, never the client.
    key: text('key').notNull().unique(),
    // The client's file name, for downloads only.
    name: text('name').notNull(),
    // Detected from the bytes, not taken from the client.
    contentType: text('content_type').notNull(),
    size: bytes('size').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (table) => [index('files_owner_id_created_at_idx').on(table.ownerId, table.createdAt)],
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

export type StoredFile = typeof files.$inferSelect;
```

- **Byte disimpan di disk; baris database menunjukkan pemiliknya.** `key` adalah lokasi berkas di disk, dan tidak ada yang dapat mengaksesnya tanpa melalui baris dengan `owner_id` yang tepat. Klien tidak pernah melihat key tersebut.
- **Jumlah byte bertipe `bigint`.** Tipe `integer` di PostgreSQL berhenti pada 2 GiB, yang dapat dengan mudah dilewati oleh berkas-berkas milik satu pengguna. `mode: 'number'` mengembalikannya sebagai angka JavaScript, akurat hingga 8 PiB.
- **Kuota adalah sebuah kolom, bukan konstanta.** Pengguna dengan paket yang lebih besar mendapatkan angka yang lebih besar, dan pengujian menetapkan angka yang kecil.
- **`storage_used` tidak boleh bernilai kurang dari nol.** Service tidak pernah mencobanya, tetapi jika perubahan di masa mendatang mengurangi sebuah berkas dua kali, PostgreSQL akan menolak penulisan tersebut alih-alih menyimpan penggunaan negatif.
- **`content_type` adalah jenis sebenarnya dari byte berkas**, yang dideteksi saat pengunggahan. Klaim dari klien tidak disimpan sama sekali.

Buat migrasi dan terapkan (lihat [Migrasi](/data/drizzle#migrasi)):

```bash
$ npx drizzle-kit generate --name=files
$ npx drizzle-kit migrate
```

#### Mengonfigurasi penyimpanan

[`@nestjs/storage`](/application/file-storage) menyimpan berkas pada **disk** bernama, dengan satu API untuk semuanya: `put()`, `get()`, `delete()`, `signedUrl()`, dan lainnya. Aplikasi ini memiliki satu disk, yaitu `files`. Di lingkungan pengembangan berupa sebuah folder; di produksi berupa sebuah bucket, karena container kehilangan sistem berkasnya setiap kali deploy, dan instance-instance sebuah API tidak saling berbagi sistem berkas.

Konfigurasi menentukan mana yang digunakan, dan memvalidasi apa yang dibutuhkan masing-masing. Disk lokal menandatangani tautan unduhannya sendiri, sehingga memerlukan kunci penandatanganan; disk S3 memerlukan sebuah bucket:

```typescript
@@filename(src/config)
import { z } from 'zod';

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().default(3000),
    DATABASE_URL: z.url(),
    // Signs the access tokens: at least 32 bytes.
    JWT_SECRET: z.string().min(32),
    // The browser origins allowed to call the API, comma-separated. None by default.
    CORS_ORIGINS: z
      .string()
      .default('')
      .transform((value) => value.split(',').map((origin) => origin.trim()).filter(Boolean))
      .pipe(z.array(z.url())),
    // Where clients reach the API: local download links point here.
    APP_URL: z.url().default('http://localhost:3000'),
    // 'local' in development, 's3' in production (AWS S3, Cloudflare R2, MinIO...).
    STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
    STORAGE_ROOT: z.string().default('storage'),
    // Signs the local disk's download links: at least 32 characters.
    STORAGE_SIGNING_KEY: z.string().min(32).optional(),
    S3_BUCKET: z.string().min(1).optional(),
    S3_REGION: z.string().min(1).optional(),
    // For S3-compatible stores only; AWS S3 needs none.
    S3_ENDPOINT: z.url().optional(),
    S3_FORCE_PATH_STYLE: z.stringbool().default(false),
  })
  .refine((env) => env.STORAGE_DRIVER !== 'local' || env.STORAGE_SIGNING_KEY, {
    path: ['STORAGE_SIGNING_KEY'],
    message: 'Required when STORAGE_DRIVER is local',
  })
  .refine((env) => env.STORAGE_DRIVER !== 's3' || env.S3_BUCKET, {
    path: ['S3_BUCKET'],
    message: 'Required when STORAGE_DRIVER is s3',
  });

export type Env = z.infer<typeof envSchema>;
```

Tambahkan kunci tersebut ke `.env`:

```bash
# Generate with: openssl rand -hex 32
STORAGE_SIGNING_KEY=
```

Sebuah factory membangun disk dari konfigurasi tersebut:

```typescript
@@filename(src/storage/storage.config)
import type { ConfigService } from '@nestjs/config';
import { LocalDisk, S3Disk, type StorageModuleOptions } from '@nestjs/storage';
import type { Env } from '../config.js';

/** One private disk, `files`: a local folder in development, a bucket in production. */
export function createStorageOptions(config: ConfigService<Env, true>): StorageModuleOptions {
  if (config.get('STORAGE_DRIVER', { infer: true }) === 's3') {
    return {
      disks: {
        // Credentials come from AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY.
        files: new S3Disk({
          bucket: config.get('S3_BUCKET', { infer: true })!,
          region: config.get('S3_REGION', { infer: true }),
          endpoint: config.get('S3_ENDPOINT', { infer: true }),
          forcePathStyle: config.get('S3_FORCE_PATH_STYLE', { infer: true }),
        }),
      },
    };
  }
  return {
    disks: {
      files: new LocalDisk({
        root: config.get('STORAGE_ROOT', { infer: true }),
        // A folder can't sign URLs the way S3 does: the app signs them, and serves them at /downloads.
        signedUrls: {
          baseUrl: `${config.get('APP_URL', { infer: true })}/downloads`,
          keys: [config.get('STORAGE_SIGNING_KEY', { infer: true })!],
        },
      }),
    },
  };
}
```

- **Disk lokal menyimpan berkas di bawah `STORAGE_ROOT`**, yaitu `storage/` di direktori proyek, dan membuatnya saat startup. Tambahkan direktori tersebut ke `.gitignore`.
- **Folder tidak dapat melakukan presign URL seperti yang dilakukan S3**, sehingga dengan `signedUrls`, disk lokal menandatangani tautannya sendiri dengan HMAC-SHA256 di bawah `baseUrl`. Aplikasi menyajikannya di `/downloads`, pada bagian [Mengunduh berkas](/tutorials/file-uploads#mengunduh-berkas).
- **Disk S3 adalah class yang sama untuk AWS S3, Cloudflare R2, dan MinIO.** [Gunakan S3 di produksi](/tutorials/file-uploads#menggunakan-s3-di-produksi) menjelaskan cara mengaturnya.

Daftarkan `StorageModule` di root module bersama factory tersebut. Module ini bersifat global, sehingga provider mana pun dapat meng-inject disk tersebut. Bersama module berkas dari bagian berikutnya, root module-nya adalah:

```typescript
@@filename(src/app.module)
import { Module, StandardSchemaValidationPipe } from '@nestjs/common';
import { APP_GUARD, APP_PIPE } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AuthenticationModule } from '@nestjs/authentication';
import { DrizzleModule } from '@nestjs/drizzle';
import { createObserveModule } from '@nestjs/observe';
import { StorageModule } from '@nestjs/storage';
import { ThrottlerGuard, ThrottlerModule, minutes, normalizeIp } from '@nestjs/throttler';
import { drizzle } from 'drizzle-orm/node-postgres';
import { accountEmail } from './auth/account-email.js';
import { AuthModule } from './auth/auth.module.js';
import { envSchema, type Env } from './config.js';
import { FilesModule } from './files/files.module.js';
import { HealthModule } from './health/health.module.js';
import { createStorageOptions } from './storage/storage.config.js';
import { UsersModule } from './users/users.module.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
  imports: [
    // First, so it shuts down last and still sends what the other modules did.
    ObserveModule.forRoot({
      // Empty until `npx @nestjs/observe link` writes the key pair into .env: the SDK then sends nothing.
      appKey: process.env.OBSERVE_APP_KEY ?? '',
      appSecret: process.env.OBSERVE_APP_SECRET ?? '',
      serviceId: 'files-api',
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
          issuer: 'files-api',
          audience: 'files-api',
          ttl: '15m',
        },
        refreshToken: { ttl: '30d', absoluteTtl: '90d' },
      }),
    }),
    StorageModule.forRootAsync({
      inject: [ConfigService],
      useFactory: createStorageOptions,
    }),
    ThrottlerModule.forRoot([
      // Per IP address, on every route.
      { name: 'default', ttl: minutes(1), limit: 100 },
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
    FilesModule,
    HealthModule,
  ],
  providers: [
    { provide: APP_PIPE, useClass: StandardSchemaValidationPipe },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule {}
```

#### Menerima unggahan

Pengguna dapat mengunggah gambar JPEG, PNG, WebP, dan GIF serta dokumen PDF, masing-masing hingga 10 MiB:

```typescript
@@filename(src/files/file-rules)
/** What users may upload: images and PDF documents, recognized by their bytes. */
export const FILE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf'];
export const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MiB
```

Route unggahan menggunakan `FileInterceptor()`, seperti halnya setiap unggahan di Nest. Pada adapter Node, interceptor ini berasal dari `@nestjs/platform-node` (lihat [Package lainnya](/http/performance#package-lainnya)). Yang khusus adalah opsi `storage`-nya: `uploadToDisk()` merupakan storage engine multer yang melakukan streaming berkas langsung ke disk saat tiba, alih-alih ke memori (default multer) atau folder sementara. Controller memiliki seluruh route dalam tutorial ini; bagian selanjutnya menjelaskan route-route setelah `findOne()`:

```typescript
@@filename(src/files/files.controller)
import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { FileInterceptor, type NodeRequest, type NodeResponse } from '@nestjs/platform-node';
import { uploadToDisk, type StoredUpload } from '@nestjs/storage';
import { ApiBody, ApiConsumes } from '@nestjs/swagger';
import { z } from 'zod';
import type { User } from '../users/user.js';
import { FILE_TYPES, MAX_FILE_SIZE } from './file-rules.js';
import { listFilesQuerySchema, type ListFilesQuery } from './files.schemas.js';
import { FilesService } from './files.service.js';

const fileId = { schema: z.uuid() };

@Controller('files')
export class FilesController {
  constructor(private readonly filesService: FilesService) {}

  @Post()
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } } })
  @UseInterceptors(
    FileInterceptor('file', {
      // Streams the file onto the disk as it arrives, after checking its first bytes.
      storage: uploadToDisk({
        contentTypes: FILE_TYPES,
        // The authentication guard has run: the key starts with the owner's id.
        key: (file, req: { user: User }) => `${req.user.id}/${randomUUID()}${file.extension}`,
      }),
      limits: { fileSize: MAX_FILE_SIZE, files: 1 },
      // File names in UTF-8, as browsers send them, rather than multer's default latin1.
      defParamCharset: 'utf8',
    }),
  )
  upload(@CurrentUser('id') userId: string, @UploadedFile() file: StoredUpload | undefined) {
    if (!file) {
      throw new BadRequestException('Attach the file as the "file" field');
    }
    return this.filesService.create(userId, file);
  }

  @Get()
  findAll(@CurrentUser('id') userId: string, @Query({ schema: listFilesQuerySchema }) query: ListFilesQuery) {
    return this.filesService.findAll(userId, query);
  }

  @Get(':id')
  findOne(@CurrentUser('id') userId: string, @Param('id', fileId) id: string) {
    return this.filesService.findOne(userId, id);
  }

  @Get(':id/content')
  content(
    @CurrentUser('id') userId: string,
    @Param('id', fileId) id: string,
    @Req() req: NodeRequest,
    @Res({ passthrough: true }) res: NodeResponse,
  ) {
    return this.filesService.content(userId, id, req, res);
  }

  @Get(':id/link')
  link(@CurrentUser('id') userId: string, @Param('id', fileId) id: string) {
    return this.filesService.link(userId, id);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentUser('id') userId: string, @Param('id', fileId) id: string) {
    return this.filesService.remove(userId, id);
  }
}
```

Saat `upload()` dijalankan, berkas sudah berada di disk dan pemeriksaan berikut telah lolos:

- **Guard dijalankan terlebih dahulu.** Request tanpa token yang valid akan menerima 401 sebelum satu byte pun dari body dibaca, sehingga `req.user` sudah terisi saat `key()` membangun key yang diawali dengan id pemilik.
- **Tipe adalah jenis sebenarnya dari byte berkas, bukan yang dikatakan klien.** Browser mengirimkan tipe yang ditebak dari nama berkas, dan skrip dapat mengirimkan apa saja. `uploadToDisk()` membaca byte-byte pertama berkas, mendeteksi tipenya dari signature byte tersebut, dan menolak apa pun yang tidak ada di `FILE_TYPES` dengan `415 Unsupported Media Type` sebelum menulis satu byte pun. Jadi, berkas teks yang dikirim sebagai `image/png` akan ditolak, dan PDF yang diubah namanya menjadi `.png` akan disimpan sebagai PDF.
- **Ukuran dihitung saat berkas di-stream.** multer berhenti membaca pada `limits.fileSize`, dan `uploadToDisk()` menolak menyimpan apa yang diterimanya: klien menerima `413 Payload Too Large`, seperti yang dijelaskan di [Batas ukuran berkas](/http/file-upload#batas-ukuran-berkas), dan tidak ada yang disimpan. `files: 1` menolak berkas kedua pada request yang sama dengan `400 Too many files`, dan berkas pertama pun tidak disimpan.
- **Key sepenuhnya milik server.** Terdiri dari id pemilik, UUID acak, dan ekstensi dari tipe yang terdeteksi. Nama berkas dari klien tidak pernah menjadi bagian dari path.

`ParseFilePipe` beserta validatornya, yang dijelaskan pada [bab unggah berkas](/http/file-upload#validasi-berkas), berjalan setelah interceptor ketika berkas yang di-stream sudah tersimpan, dan `FileTypeValidator` membutuhkan berkas berada di memori. Dengan `uploadToDisk()`, engine melakukan kedua pemeriksaan tersebut. `@UploadedFile()` kemudian mengembalikan `StoredUpload`: `key`, `size`, dan `contentType` (tipe yang terdeteksi), beserta `originalname` dan `mimetype` dari multer yang merupakan klaim klien.

`defParamCharset: 'utf8'` penting untuk nama berkas yang bukan ASCII biasa, seperti nama faktur bahasa Jerman dengan umlaut. Browser dan curl mengirimkan nama berkas dalam UTF-8, dan multer secara default men-decode-nya sebagai Latin-1, sehingga setiap karakter non-ASCII akan disimpan sebagai dua karakter yang salah.

#### Tetap dalam batas kuota

Berkas telah tersimpan; mencatatnya adalah tugas service, begitu pula menjaga kuota. Versi yang tampak jelas akan membaca penggunaan pengguna, memeriksa apakah berkas baru muat, lalu menulis penggunaan baru. Dua unggahan yang tiba bersamaan akan membaca penggunaan yang sama, keduanya lolos pemeriksaan, dan keduanya tercatat. Sebuah pengujian di akhir tutorial ini mengirimkan lima unggahan berukuran 3.000 byte sekaligus terhadap kuota 10.000 byte: versi tersebut menerima kelimanya pada setiap pengujian.

Service di bawah ini memeriksa dan mengambil kuota dalam satu pernyataan:

```typescript
@@filename(src/files/files.service)
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { StorageDisk, type StoredUpload } from '@nestjs/storage';
import { and, desc, eq, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { files, users } from '../database/schema.js';
import type { ListFilesQuery } from './files.schemas.js';

// What the API returns: everything but the storage key.
const columns = {
  id: files.id,
  name: files.name,
  contentType: files.contentType,
  size: files.size,
  createdAt: files.createdAt,
};

@Injectable()
export class FilesService {
  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    // The default disk: the only one, `files`.
    private readonly disk: StorageDisk,
  ) {}

  /** Records an upload that `uploadToDisk()` has already stored, if it fits in the owner's quota. */
  async create(ownerId: string, upload: StoredUpload) {
    try {
      return await this.db.transaction(async (tx) => {
        // Checks and takes the quota in one statement: two uploads can't both fit in the last free bytes.
        const [owner] = await tx
          .update(users)
          .set({ storageUsed: sql`${users.storageUsed} + ${upload.size}` })
          .where(and(eq(users.id, ownerId), sql`${users.storageUsed} + ${upload.size} <= ${users.storageQuota}`))
          .returning({ id: users.id });
        if (!owner) {
          throw new ConflictException('Storage quota exceeded');
        }
        const [file] = await tx
          .insert(files)
          .values({
            ownerId,
            key: upload.key,
            name: displayName(upload.originalname),
            // Detected from the bytes: `upload.mimetype` is only what the client claimed.
            contentType: upload.contentType,
            size: upload.size,
          })
          .returning(columns);
        return file;
      });
    } catch (error) {
      // The bytes are stored already: don't leave them behind for a file that doesn't exist.
      await this.disk.delete(upload.key);
      throw error;
    }
  }

  findAll(ownerId: string, { limit, offset }: ListFilesQuery) {
    return this.db
      .select(columns)
      .from(files)
      .where(eq(files.ownerId, ownerId))
      .orderBy(desc(files.createdAt), desc(files.id))
      .limit(limit)
      .offset(offset);
  }

  async findOne(ownerId: string, id: string) {
    const [file] = await this.db.select(columns).from(files).where(this.owned(ownerId, id));
    return file ?? notFound();
  }

  async usage(ownerId: string) {
    const [usage] = await this.db
      .select({ used: users.storageUsed, quota: users.storageQuota })
      .from(users)
      .where(eq(users.id, ownerId));
    return usage;
  }

  // content(), link() and remove() follow in the next sections.

  private owned(ownerId: string, id: string) {
    return and(eq(files.id, id), eq(files.ownerId, ownerId));
  }
}

function notFound(): never {
  throw new NotFoundException('File not found');
}

/** The client's file name, without control characters, at most 255 characters. */
function displayName(originalname: string): string {
  const name = originalname.replace(/[\x00-\x1f\x7f]/g, '').trim();
  return name.slice(0, 255) || 'file';
}
```

- **`UPDATE` hanya menambahkan ukuran berkas jika jumlahnya tetap berada dalam batas kuota.** PostgreSQL mengunci baris pengguna saat memperbaruinya, sehingga `UPDATE` unggahan kedua menunggu transaksi pertama selesai, lalu melihat penggunaan yang tersisa. Ketika berkas tidak muat, pernyataan tersebut tidak mengubah baris apa pun dan tidak mengembalikan apa pun, lalu service melempar error.
- **Baris dan penggunaan berubah secara bersamaan.** Penyisipan berjalan dalam [transaksi](/data/drizzle#transaksi-drizzle) yang sama, melalui `tx`, sehingga penyisipan yang gagal mengembalikan kuota.
- **Byte dari unggahan yang ditolak dihapus.** `uploadToDisk()` menyimpannya sebelum handler berjalan. Apa pun yang gagal setelahnya, baik kuota maupun error database, blok `catch` akan menghapusnya sehingga unggahan yang ditolak tidak memakai ruang yang tidak terhitung oleh kuota.
- **Jawaban kuota adalah 409, bukan 413.** Status `413` memberi tahu klien bahwa berkas ini terlalu besar untuk pernah diterima. Status `409 Conflict` memberi tahu bahwa request sudah benar tetapi status akun menolaknya: hapus beberapa berkas, dan unggahan yang sama akan berhasil.
- **Ukuran dan tipe berasal dari unggahan**, sebagaimana tersimpan: `upload.size` adalah jumlah byte yang ditulis, dan `upload.contentType` adalah tipe yang terdeteksi.

Daftar berkas menerima ukuran halaman dan offset, seperti halnya catatan pada tutorial JWT:

```typescript
@@filename(src/files/files.schemas)
import { z } from 'zod';

export const listFilesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});
export type ListFilesQuery = z.infer<typeof listFilesQuerySchema>;
```

Klien yang mengetahui jumlah penggunaan dapat memberikan peringatan sebelum unggahan ditolak:

```typescript
@@filename(src/files/storage-usage.controller)
import { Controller, Get } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { FilesService } from './files.service.js';

@Controller('me/storage')
export class StorageUsageController {
  constructor(private readonly filesService: FilesService) {}

  // Bytes used and allowed, so a client can warn before an upload is refused.
  @Get()
  usage(@CurrentUser('id') userId: string) {
    return this.filesService.usage(userId);
  }
}
```

#### Mengunduh berkas

Pengunduhan melalui service, yang mencari berkas berdasarkan id dan pemiliknya, sehingga berkas milik orang lain menghasilkan 404, sama seperti berkas yang tidak ada. Ada dua cara untuk menyerahkan berkas:

```typescript
@@filename(src/files/files.service)
import type { NodeRequest, NodeResponse } from '@nestjs/platform-node';
import { serveFile, StorageDisk, type StoredUpload } from '@nestjs/storage';
// ...

  /** Streams the file as the response, with its type, length and name. */
  async content(ownerId: string, id: string, req: NodeRequest, res: NodeResponse) {
    const { key, name } = await this.stored(ownerId, id);
    return serveFile(this.disk, key, { req, res, filename: name });
  }

  /** A link that downloads the file without a token, for the next five minutes. */
  async link(ownerId: string, id: string) {
    const { key, name } = await this.stored(ownerId, id);
    const url = await this.disk.signedUrl(key, { expiresIn: '5m', filename: name });
    return { url, expiresIn: 300 };
  }
  // ...

  private async stored(ownerId: string, id: string) {
    const [file] = await this.db
      .select({ key: files.key, name: files.name })
      .from(files)
      .where(this.owned(ownerId, id));
    return file ?? notFound();
  }
  // ...
}
```

- **`content()` melakukan streaming berkas melalui API.** `serveFile()` mengembalikan `StreamableFile` dari stream disk sehingga berkas tidak pernah berada seluruhnya di memori, lengkap dengan `Content-Type` (tipe yang terdeteksi), `Content-Length`, `Content-Disposition: attachment` dengan nama asli berkas, `ETag`, `Cache-Control: private` agar tidak ada cache bersama yang menyimpan berkas pengguna, serta `X-Content-Type-Options: nosniff` agar browser tidak pernah menebak ulang tipenya. Method ini menjawab request `Range` dengan `206`, yang memungkinkan pengunduhan dilanjutkan kembali. Lihat [Penyimpanan berkas](/application/file-storage#mengunggah-foto-produk) untuk detailnya, dan [Header response](/http/file-upload#header-response) untuk `StreamableFile` itu sendiri.
- **`link()` mengembalikan signed URL**, yang dapat mengunduh berkas tanpa token selama lima menit ke depan. Halaman web dapat meletakkannya di dalam tautan atau tag `<img>`, yang tidak dapat mengirimkan header `Authorization`, dan dengan S3 pengunduhan tidak melewati API sama sekali. Siapa pun yang memegang tautan tersebut dapat menggunakannya hingga kedaluwarsa, dan tautan tidak dapat dicabut, jadi pastikan masa berlakunya singkat. Kepemilikan diperiksa saat tautan diterbitkan; tautan itu sendiri tidak memerlukan pemeriksaan.
- **Nama asli berasal dari klien**, disimpan apa adanya tanpa karakter kontrol. Nama tersebut hanya dikirim kembali sebagai nama unduhan: `serveFile()` menempatkannya di `Content-Disposition` dengan fallback ASCII, dan `filename*` untuk sisanya.

Dengan S3, signed link mengarah ke bucket yang memverifikasinya sendiri. Dengan disk lokal, tautan mengarah ke aplikasi yang memerlukan route untuk memverifikasinya dan menyajikan berkas:

```typescript
@@filename(src/files/downloads.controller)
import { Controller, Get, Req, Res } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import type { NodeRequest, NodeResponse } from '@nestjs/platform-node';
import { serveSignedUrl, StorageDisk } from '@nestjs/storage';
import { ApiSecurity } from '@nestjs/swagger';

/**
 * Serves the local disk's signed links. They carry their own permission, so the route is
 * public. With S3, the links point at the bucket, and this route answers 404.
 */
@Public()
@ApiSecurity({})
@Controller('downloads')
export class DownloadsController {
  constructor(private readonly disk: StorageDisk) {}

  @Get()
  download(@Req() req: NodeRequest, @Res({ passthrough: true }) res: NodeResponse) {
    return serveSignedUrl(this.disk, { req, res });
  }
}
```

Route ini bersifat `@Public()`: jika tidak, guard autentikasi akan meminta token, sedangkan tanda tangan tautan itulah izinnya. `serveSignedUrl()` memeriksa tanda tangan serta masa kedaluwarsa, dan menjawab `403` untuk tautan yang telah diubah atau kedaluwarsa.

```typescript
@@filename(src/files/files.module)
import { Module } from '@nestjs/common';
import { DownloadsController } from './downloads.controller.js';
import { FilesController } from './files.controller.js';
import { FilesService } from './files.service.js';
import { StorageUsageController } from './storage-usage.controller.js';

@Module({
  controllers: [FilesController, StorageUsageController, DownloadsController],
  providers: [FilesService],
})
export class FilesModule {}
```

#### Menghapus file

Sebuah file adalah satu baris dan sejumlah byte, di dalam dua sistem yang tidak dapat berbagi transaksi. Salah satunya harus dijalankan lebih dulu, dan apa pun urutannya, crash di antara keduanya akan meninggalkan sisa:

- **Byte terlebih dulu, lalu baris:** crash meninggalkan baris yang byte-nya sudah hilang. Pengguna melihat file tersebut di daftar mereka, dan pengunduhannya gagal.
- **Baris terlebih dulu, lalu byte:** crash meninggalkan byte yang tidak dirujuk oleh baris mana pun, yang disebut **orphan**. Pengguna tidak melihat ada yang salah; biayanya adalah ruang penyimpanan.

Jadi, baris dihapus terlebih dulu:

```typescript
@@filename(src/files/files.service)
import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
// ...

@Injectable()
export class FilesService {
  private readonly logger = new Logger(FilesService.name);

  // ...

  async remove(ownerId: string, id: string): Promise<void> {
    // The row first, and the quota with it, in one transaction.
    const { key } = await this.db.transaction(async (tx) => {
      const [deleted] = await tx
        .delete(files)
        .where(this.owned(ownerId, id))
        .returning({ key: files.key, size: files.size });
      if (!deleted) {
        notFound();
      }
      await tx
        .update(users)
        .set({ storageUsed: sql`${users.storageUsed} - ${deleted.size}` })
        .where(eq(users.id, ownerId));
      return deleted;
    });
    // Then the bytes. If this fails, they're an orphan, which the cleanup job removes;
    // the file is gone for the user either way.
    try {
      await this.disk.delete(key);
    } catch (error) {
      this.logger.warn(`Could not delete ${key}: ${String(error)}`);
    }
  }
  // ...
}
```

Baris dan perubahan pemakaian kuota dilakukan dalam satu transaksi, dan byte dihapus setelah transaksi tersebut di-commit. Dua request `DELETE` untuk file yang sama tidak membebaskan ruangnya dua kali: `DELETE` kedua menunggu lock transaksi pertama pada baris tersebut, lalu tidak menemukan apa pun, dan menjawab dengan 404. Jika penghapusan byte gagal, request tetap berhasil, karena file sudah hilang bagi pengguna, dan byte tersebut menjadi orphan.

Orphan berasal dari tiga tempat: proses yang berhenti di antara penyimpanan unggahan dan pencatatannya, penghapusan byte yang gagal, serta pengguna yang dihapus, yang barisnya dihapus oleh `ON DELETE CASCADE` dari foreign key tetapi byte-nya tidak dapat ikut dihapus. Sebuah pekerjaan pembersihan menghapusnya. Sekali sehari, pekerjaan ini mendaftar isi disk dengan `listAll()`, yang mengembalikan `key` dan `lastModified` setiap file, mencari key tersebut di tabel `files` secara bertahap (batch), lalu menghapus file yang tidak memiliki baris dan berusia lebih dari satu jam. Batas usia tersebut menjaganya agar tidak menyentuh unggahan yang sudah tersimpan tetapi belum tercatat. Jalankan dengan [`@nestjs/schedule`](/application/task-scheduling), pada satu instance dalam satu waktu dengan [`@nestjs/locks`](/reliability/locks#jalankan-setiap-job-pada-satu-instance). Saat pengguna menghapus akunnya, key file dimulai dengan id mereka, sehingga `listAll()` dengan `prefix` tersebut langsung menemukan file mereka.

#### Menggunakan S3 di produksi

Di produksi, disk berupa sebuah bucket. Hanya lingkungan yang berubah: setiap service, controller, dan tautan bertanda tangan tetap berfungsi. `S3Disk` membaca kredensialnya dari variabel standar `AWS_ACCESS_KEY_ID` dan `AWS_SECRET_ACCESS_KEY`. Untuk AWS S3:

```bash
STORAGE_DRIVER=s3
S3_BUCKET=files-api-production
S3_REGION=eu-central-1
AWS_ACCESS_KEY_ID=
AWS_SECRET_ACCESS_KEY=
```

Untuk penyimpanan yang kompatibel dengan S3, tambahkan `S3_ENDPOINT`: `https://<account id>.r2.cloudflarestorage.com` dengan `S3_REGION=auto` untuk Cloudflare R2, atau URL server MinIO dengan `S3_FORCE_PATH_STYLE=true`. Pengaturan yang hilang akan menghentikan aplikasi saat startup, sebelum menerima unggahan:

```bash
$ STORAGE_DRIVER=s3 npm run start
ERROR [ExceptionHandler] Error: Config validation error: S3_BUCKET: Required when STORAGE_DRIVER is s3
$ STORAGE_DRIVER=s3 S3_BUCKET=files-api-production npm run start
ERROR [ExceptionHandler] TypeError: S3Disk needs credentials: pass `credentials: { accessKeyId, secretAccessKey }` (or a function returning them), or set AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY
```

Dengan disk S3, `GET /files/:id/link` mengembalikan presigned URL ke bucket yang kedaluwarsa setelah 300 detik dan membawa nama unduhan, serta route `/downloads` aplikasi menjawab dengan 404 (di sini untuk penyimpanan di `localhost:9000`, bucket `files-dev`, path-style):

```json
{"url":"http://localhost:9000/files-dev/d4614e84-dc0c-4539-a0af-3c7131b2a11a/dae1b7a8-0e79-429e-9c69-e572cdf20174.png?response-content-disposition=attachment%3B%20filename%3D%22avatar2.png%22&X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=...&X-Amz-Date=20261119T224101Z&X-Amz-Expires=300&X-Amz-SignedHeaders=host&X-Amz-Signature=0323f9039100...","expiresIn":300}
```

Saat bucket tidak dapat dijangkau, unggahan gagal dengan status 500, dan tidak ada yang dicatat.

Unggahan di-stream ke S3 sama seperti ke folder: file hingga 8 MiB diunggah dalam satu request, dan file yang lebih besar, atau stream yang panjangnya tidak diketahui di awal, diunggah sebagai multipart upload, yang akan dibatalkan jika terjadi kegagalan, sehingga unggahan yang gagal tidak pernah menjadi sebuah file. `S3Disk` berkomunikasi dengan S3 melalui `fetch`, dengan Signature Version 4 dari `node:crypto`, sehingga tidak ada AWS SDK yang perlu dipasang. Lihat [Gunakan S3 atau R2 di produksi](/application/file-storage#gunakan-s3-atau-r2-di-production) untuk percobaan ulang, timeout, dan layanan lainnya.

#### Cobalah

Jalankan aplikasi:

```bash
$ npm run start
```

Daftar akun, lalu simpan access token (token dan nilai panjang dipersingkat di sini dan di bawah):

```bash
$ curl localhost:3000/auth/sign-up --json '{"email":"ada@example.com","password":"correct horse battery"}'
{"accessToken":"eyJhbGciOiJIUzI1NiIs...","refreshToken":"...","expiresIn":900}
$ ADA="Authorization: Bearer eyJhbGciOiJIUzI1NiIs..."
```

Unggah gambar dari direktori yang berisi `avatar.png` (dan salinannya, `avatar2.png`), PDF kecil bernama `Rechnung März "Q1".pdf`, `notes.txt`, dan `video.png` berukuran 11 MiB. File teks yang dideklarasikan sebagai gambar akan ditolak, begitu juga file di atas 10 MiB, dan tidak ada satu pun yang disimpan:

```bash
$ curl localhost:3000/files -H "$ADA" -F file=@avatar.png
{"id":"e48f0fb4-2033-43e3-82d7-0070d56aac80","name":"avatar.png","contentType":"image/png","size":80,"createdAt":"2026-11-19T22:32:19.415Z"}
$ curl localhost:3000/files -H "$ADA" -F 'file=@notes.txt;type=image/png'
{"message":"File type not allowed. Allowed types: image/jpeg, image/png, image/webp, image/gif, application/pdf","error":"Unsupported Media Type","statusCode":415}
$ curl localhost:3000/files -H "$ADA" -F file=@video.png
{"message":"File too large","error":"Payload Too Large","statusCode":413}
```

Unggah PDF dengan nama yang bukan ASCII biasa, lalu daftar semua file dari yang terbaru:

```bash
$ curl localhost:3000/files -H "$ADA" -F 'file=@Rechnung März "Q1".pdf'
{"id":"c45d329d-3130-47b6-bf1e-07b5a5d4cb50","name":"Rechnung März \"Q1\".pdf","contentType":"application/pdf","size":30,"createdAt":"2026-11-19T22:32:19.517Z"}
$ curl localhost:3000/files -H "$ADA"
[{"id":"c45d329d-3130-47b6-bf1e-07b5a5d4cb50","name":"Rechnung März \"Q1\".pdf",...},{"id":"e48f0fb4-2033-43e3-82d7-0070d56aac80","name":"avatar.png",...}]
```

Unduh gambar melalui API, lalu lihat headernya. Nama PDF mendapatkan fallback ASCII, dan nama aslinya diletakkan di `filename*`. Range request mendapatkan `206`:

```bash
$ curl -sD - -o avatar-copy.png localhost:3000/files/e48f0fb4-2033-43e3-82d7-0070d56aac80/content -H "$ADA" | grep -iE '^(HTTP|content-|cache-control|x-content|etag)'
HTTP/1.1 200 OK
X-Content-Type-Options: nosniff
ETag: "50-660a8b34ff823"
Cache-Control: private
Content-Type: image/png
Content-Disposition: attachment; filename="avatar.png"
Content-Length: 80
$ curl -sD - -o /dev/null localhost:3000/files/c45d329d-3130-47b6-bf1e-07b5a5d4cb50/content -H "$ADA" | grep -i content-disposition
Content-Disposition: attachment; filename="Rechnung M_rz _Q1_.pdf"; filename*=UTF-8''Rechnung%20M%C3%A4rz%20%22Q1%22.pdf
$ curl -s -o /dev/null -w '%{http_code}\n' -r 0-7 localhost:3000/files/e48f0fb4-2033-43e3-82d7-0070d56aac80/content -H "$ADA"
206
```

Ambil tautan bertanda tangan, lalu unduh file dengannya tanpa token. Tautan yang diubah akan ditolak:

```bash
$ curl localhost:3000/files/e48f0fb4-2033-43e3-82d7-0070d56aac80/link -H "$ADA"
{"url":"http://localhost:3000/downloads?key=d4614e84-dc0c-4539-a0af-3c7131b2a11a%2F8758a3d5-f18a-4cc2-a65c-970825c0de30.png&expires=1795127846&disposition=attachment%3B+filename%3D%22avatar.png%22&signature=PgRNmG5AH1hf...","expiresIn":300}
$ LINK="http://localhost:3000/downloads?key=...&signature=PgRNmG5AH1hf..."
$ curl -sD - -o /dev/null "$LINK" | grep -iE '^(HTTP|content-)'
HTTP/1.1 200 OK
Content-Type: image/png
Content-Disposition: attachment; filename="avatar.png"
Content-Length: 80
$ curl "${LINK/avatar/secret}"
{"message":"Invalid signed URL","error":"Forbidden","statusCode":403}
```

Pengguna kedua yang mendaftar, dengan token di `BOB`, mendapatkan 404 untuk file milik Ada, baik saat meminta metadata file, kontennya, maupun tautannya:

```bash
$ curl localhost:3000/files/e48f0fb4-2033-43e3-82d7-0070d56aac80/link -H "$BOB"
{"message":"File not found","error":"Not Found","statusCode":404}
```

Berikan kuota 200 byte kepada Ada, lalu penuhi kuota tersebut. Menghapus file akan mengembalikan ruangnya, tetapi belum cukup untuk 80 byte lainnya:

```bash
$ docker exec files-db psql -U postgres -d files -c "UPDATE users SET storage_quota = 200 WHERE email = 'ada@example.com'"
$ curl localhost:3000/files -H "$ADA" -F file=@avatar2.png
{"id":"19b1b81b-7513-4dd2-b116-c1f556deb190","name":"avatar2.png","contentType":"image/png","size":80,"createdAt":"2026-11-19T22:32:36.780Z"}
$ curl localhost:3000/me/storage -H "$ADA"
{"used":190,"quota":200}
$ curl -i -X DELETE localhost:3000/files/c45d329d-3130-47b6-bf1e-07b5a5d4cb50 -H "$ADA"
HTTP/1.1 204 No Content
$ curl localhost:3000/me/storage -H "$ADA"
{"used":160,"quota":200}
$ curl localhost:3000/files -H "$ADA" -F file=@avatar2.png
{"message":"Storage quota exceeded","error":"Conflict","statusCode":409}
```

File-file tersebut berada di dalam `storage/`, satu folder per pengguna, dengan key yang dipilih oleh server. Unggahan yang ditolak tidak meninggalkan apa pun:

```bash
$ find storage -type f
storage/d4614e84-dc0c-4539-a0af-3c7131b2a11a/dae1b7a8-0e79-429e-9c69-e572cdf20174.png
storage/d4614e84-dc0c-4539-a0af-3c7131b2a11a/8758a3d5-f18a-4cc2-a65c-970825c0de30.png
```

#### Mengujinya

Jaminan yang penting di sini berkaitan dengan konkurensi, sedangkan database in-process seperti PGlite hanya memiliki satu koneksi, tempat request tidak pernah benar-benar saling beradu. Karena itu, pengujian dijalankan terhadap server PostgreSQL sungguhan melalui connection pool, seperti pada [tutorial e-commerce](/tutorials/ecommerce-backend#uji). File disimpan ke `InMemoryDisk`, yang berperilaku seperti disk lainnya dan memungkinkan pengujian memeriksa apa saja yang tersimpan dengan `keys()`. Melakukan override `STORAGE_MODULE_OPTIONS` menggantikan nilai yang seharusnya dikembalikan factory (lihat [Pengujian](/application/file-storage#pengujian)). Konfigurasi tetap membutuhkan signing key, jadi tambahkan satu ke lingkungan pengujian:

```typescript
@@filename(vitest.config.e2e)
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.e2e-spec.ts'],
    env: {
      DATABASE_URL: 'postgres://unused-in-tests',
      JWT_SECRET: 'test-only-jwt-secret-of-at-least-32-bytes',
      STORAGE_SIGNING_KEY: 'test-only-signing-key-0123456789abcdef',
    },
  },
});
```

`app.inject()` mengirimkan body request apa adanya, sehingga pengujian membangun body multipart-nya menggunakan `FormData` milik platform, melalui `Request`, yang melakukan encoding dan menentukan boundary-nya:

```typescript
@@filename(test/files.e2e-spec)
import { fileURLToPath } from 'node:url';
import { PasswordHasher } from '@nestjs/authentication';
import { getDrizzleToken } from '@nestjs/drizzle';
import { NodeAdapter, type NestNodeApplication } from '@nestjs/platform-node';
import { InMemoryDisk, STORAGE_MODULE_OPTIONS } from '@nestjs/storage';
import { Test } from '@nestjs/testing';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { AppModule } from '../src/app.module.js';
import { files, users } from '../src/database/schema.js';

// A real PostgreSQL with a pool, so concurrent uploads really race.
const url = process.env.TEST_DATABASE_URL;

/** A file that starts like a PNG, padded to `size` bytes. */
const png = (size: number) =>
  Buffer.concat([Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'), Buffer.alloc(size - 16)]);

/** A multipart/form-data body, built by the platform's FormData. */
async function form(content: Buffer, filename: string, type = 'application/octet-stream') {
  const body = new FormData();
  body.append('file', new Blob([content], { type }), filename);
  const req = new Request('http://localhost/', { method: 'POST', body });
  return {
    payload: Buffer.from(await req.arrayBuffer()),
    headers: { 'content-type': req.headers.get('content-type')! },
  };
}

describe.skipIf(!url)('Files API (e2e)', () => {
  const db = drizzle({ client: new Pool({ connectionString: url, max: 20 }) });
  const disk = new InMemoryDisk({
    signedUrls: { baseUrl: 'http://localhost:3000/downloads', keys: ['test-only-signing-key-0123456789abcdef'] },
  });
  let app: NestNodeApplication;

  beforeAll(async () => {
    await migrate(db, { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
    await db.execute(sql`TRUNCATE users, refresh_tokens CASCADE`);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(getDrizzleToken())
      .useValue(db)
      // scrypt at the default cost takes 128 MiB and a few hundred ms per hash.
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      // The files go to memory: the test checks what the disk holds with keys().
      .overrideProvider(STORAGE_MODULE_OPTIONS)
      .useValue({ disks: { files: disk } })
      .compile();
    app = moduleRef.createNestApplication<NestNodeApplication>(new NodeAdapter());
    await app.init();
  });

  afterAll(() => app.close()); // closes the pool too
  beforeEach(() => disk.clear());

  let clients = 0;

  /** Signs a user up, and returns the headers that authenticate as them. */
  async function signUp(email: string) {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/sign-up',
      payload: { email, password: 'correct horse battery' },
      // Sign-up is rate-limited per IP address: each user gets an address of their own.
      remoteAddress: `10.0.0.${++clients}`,
    });
    return { authorization: `Bearer ${res.json<{ accessToken: string }>().accessToken}` };
  }

  async function upload(headers: Record<string, string>, content: Buffer, filename: string, type?: string) {
    const body = await form(content, filename, type);
    return app.inject({ method: 'POST', url: '/files', headers: { ...headers, ...body.headers }, payload: body.payload });
  }

  it('uploads a file and streams it back with its type and name', async () => {
    const ada = await signUp('ada@example.com');
    const content = png(2048);

    const created = await upload(ada, content, 'avatar.png', 'image/png');
    expect(created.statusCode).toBe(201);
    const file = created.json<{ id: string }>();
    expect(file).toMatchObject({ name: 'avatar.png', contentType: 'image/png', size: 2048 });

    const download = await app.inject({ method: 'GET', url: `/files/${file.id}/content`, headers: ada });
    expect(download.statusCode).toBe(200);
    expect(download.headers['content-type']).toBe('image/png');
    expect(download.headers['content-disposition']).toBe('attachment; filename="avatar.png"');
    expect(download.rawPayload).toEqual(content);
  });

  it('refuses a file of the wrong type, or too large, and stores nothing', async () => {
    const ada = await signUp('ada-refused@example.com');

    // A text file that claims to be an image: the bytes decide.
    const text = await upload(ada, Buffer.from('<script>alert(1)</script>'), 'cat.png', 'image/png');
    expect(text.statusCode).toBe(415);
    const big = await upload(ada, png(10 * 1024 * 1024 + 1), 'big.png', 'image/png');
    expect(big.statusCode).toBe(413);

    expect(disk.keys()).toEqual([]);
    const usage = await app.inject({ method: 'GET', url: '/me/storage', headers: ada });
    expect(usage.json()).toMatchObject({ used: 0 });
  });

  it('never lets concurrent uploads exceed the quota', async () => {
    const ada = await signUp('ada-quota@example.com');
    await db.update(users).set({ storageQuota: 10_000 }).where(eq(users.email, 'ada-quota@example.com'));

    // Five uploads of 3,000 bytes at once, against 10,000 bytes of quota: three fit.
    const results = await Promise.all(Array.from({ length: 5 }, (_, i) => upload(ada, png(3_000), `${i}.png`)));

    expect(results.map((res) => res.statusCode).sort()).toEqual([201, 201, 201, 409, 409]);
    const usage = await app.inject({ method: 'GET', url: '/me/storage', headers: ada });
    expect(usage.json()).toEqual({ used: 9_000, quota: 10_000 });
    // The refused uploads' bytes were deleted again.
    expect(disk.keys()).toHaveLength(3);
  });

  it("answers 404 for someone else's file", async () => {
    const ada = await signUp('ada-owner@example.com');
    const bob = await signUp('bob@example.com');
    const { id } = (await upload(ada, png(100), 'avatar.png')).json<{ id: string }>();

    for (const path of [`/files/${id}`, `/files/${id}/content`, `/files/${id}/link`]) {
      expect((await app.inject({ method: 'GET', url: path, headers: bob })).statusCode).toBe(404);
    }
    expect((await app.inject({ method: 'DELETE', url: `/files/${id}`, headers: bob })).statusCode).toBe(404);
    expect(disk.keys()).toHaveLength(1);
  });

  it('downloads through a signed link, which works without a token', async () => {
    const ada = await signUp('ada-link@example.com');
    const { id } = (await upload(ada, png(100), 'avatar.png')).json<{ id: string }>();

    const { url: link } = (await app.inject({ method: 'GET', url: `/files/${id}/link`, headers: ada })).json<{ url: string }>();
    const { pathname, search } = new URL(link);
    const download = await app.inject({ method: 'GET', url: pathname + search });
    expect(download.statusCode).toBe(200);
    expect(download.rawPayload).toEqual(png(100));

    const tampered = await app.inject({ method: 'GET', url: pathname + search.replace('avatar', 'secret') });
    expect(tampered.statusCode).toBe(403);
  });

  it('deletes the row, then the bytes, once even when asked twice at once', async () => {
    const ada = await signUp('ada-delete@example.com');
    const { id } = (await upload(ada, png(500), 'avatar.png')).json<{ id: string }>();

    const results = await Promise.all([1, 2].map(() => app.inject({ method: 'DELETE', url: `/files/${id}`, headers: ada })));

    expect(results.map((res) => res.statusCode).sort()).toEqual([204, 404]);
    const usage = await app.inject({ method: 'GET', url: '/me/storage', headers: ada });
    expect(usage.json()).toMatchObject({ used: 0 });
    expect(disk.keys()).toEqual([]);
    expect(await db.select().from(files).where(eq(files.id, id))).toEqual([]);
  });
});
```

Buat database untuk pengujian karena pengujian akan melakukan truncate tabel, lalu jalankan kedua file pengujian secara berurutan:

```bash
$ docker exec files-db psql -U postgres -c "CREATE DATABASE files_test"
$ TEST_DATABASE_URL=postgres://postgres:files@localhost:5432/files_test npm run test:e2e -- --no-file-parallelism

 Test Files  2 passed (2)
      Tests  11 passed (11)
```

File kedua adalah [pengujian store refresh-token](/tutorials/rest-api-jwt-authentication#uji-aplikasi) dari tutorial JWT tanpa perubahan. Keduanya melakukan truncate pada tabel di database yang sama, sehingga digunakan `--no-file-parallelism`.

Ganti `UPDATE` kuota di dalam `create()` dengan pembacaan, pemeriksaan di JavaScript, dan penulisan, maka pengujian "never lets concurrent uploads exceed the quota" akan gagal: kelima unggahan akan mendapatkan 201.

#### Daftar periksa produksi

Semua yang ada di [daftar periksa](/tutorials/rest-api-jwt-authentication#daftar-periksa-production) tutorial JWT berlaku di sini. Khusus untuk file:

- **Atur `STORAGE_DRIVER` ke `s3`.** File di disk kontainer akan hilang pada deploy berikutnya, dan instance lain tidak dapat membacanya. Storage module mencatat peringatan saat startup ketika menemukan disk lokal dengan `NODE_ENV=production`.
- **Biarkan bucket tetap privat.** Setiap unduhan melalui API atau tautan bertanda tangan, sehingga bucket tidak memerlukan akses publik sama sekali. Berikan aplikasi izin `s3:GetObject`, `s3:PutObject`, `s3:DeleteObject`, dan `s3:ListBucket` pada bucket tersebut, dan tidak yang lain. Tanpa `s3:ListBucket`, S3 menjawab request untuk file yang tidak ada dengan `403` alih-alih `404`.
- **Batalkan multipart upload yang tidak selesai.** Aturan lifecycle pada bucket yang membatalkannya setelah satu hari akan menghapus bagian-bagian yang ditinggalkan unggahan yang crash. Pekerjaan pembersihan menghapus orphan yang berupa file utuh.
- **Naikkan batas waktu request untuk file besar.** Node adapter mempertahankan `requestTimeout` bawaan Node sebesar 300 detik (lihat [Timeout server](/http/performance#timeout-server)): unggahan 10 MiB pada koneksi seluler yang lambat masih muat, tetapi unggahan 1 GB mungkin tidak. Proxy di depan API biasanya juga memiliki batas ukuran body tersendiri.
- **Jangan pernah menyajikan unggahan secara inline dari origin API Anda.** `serveFile()` mengirimkan `attachment` kecuali Anda meminta `inline`, dan itu pun hanya untuk tipe yang tidak dapat menjalankan skrip, dengan `nosniff`. Pertahankan seperti itu: file HTML atau SVG yang diunggah dan ditampilkan secara inline akan berjalan dengan cookie situs Anda.
- **Buat masa berlaku tautan tetap singkat.** Lima menit sudah sangat cukup untuk tautan yang langsung digunakan oleh sebuah halaman. Untuk disk lokal di lingkungan pengembangan dan CI, simpan signing key di dalam secret, dan lakukan rotasi dengan menempatkan key baru di urutan pertama pada `keys`.
- **Berikan pasangan key Observe tersendiri untuk produksi**, dari halaman **API Keys** proyek, sebagai `OBSERVE_APP_KEY` dan `OBSERVE_APP_SECRET` di lingkungan platform: `start:prod` tidak memuat `.env`. [NestJS Observe](/observability/overview) kemudian mencatat panggilan `fetch` keluar sebagai span, bersarang di bawah method yang memanggilnya, di samping pernyataan SQL (lihat [Query database dan HTTP keluar](/observability/sdk#query-basis-data-dan-http-keluar)). `S3Disk` menggunakan `fetch`, sehingga unggahan yang lambat menunjukkan apakah ia menunggu S3 atau PostgreSQL.

[Daftar periksa bab penyimpanan file](/application/file-storage#production-checklist) membahas file publik di balik CDN, enkripsi dengan KMS key Anda sendiri, dan CORS untuk unggahan dari browser.

#### Langkah selanjutnya

- Biarkan klien mengunggah file besar langsung ke bucket dengan URL unggahan bertanda tangan, lalu catat setelahnya: [Unggah langsung ke penyimpanan dari aplikasi seluler](/application/file-storage#upload-langsung-ke-storage-dari-aplikasi-mobile).
- Terima file CSV dan format lain tanpa tanda tangan: [Terima CSV dan format teks lainnya](/application/file-storage#menerima-csv-dan-format-teks-lainnya).
- Jalankan pembersihan orphan sesuai jadwal pada satu instance: [Penjadwalan tugas](/application/task-scheduling) dan [Distributed locks](/reliability/locks).
- Bagikan file antarpengguna dengan izin yang diperiksa per file: [Otorisasi](/security/authorization).
- Pantau unggahan yang lambat di produksi, request demi request: [Observabilitas](/observability/overview).
