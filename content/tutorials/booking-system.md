### Membangun sistem pemesanan di Node.js tanpa pemesanan ganda

Bangun sistem pemesanan dan reservasi di Node.js dengan NestJS dan PostgreSQL yang tidak pernah mengalami pemesanan ganda, lengkap dengan slot tersedia, zona waktu, dan pembatalan.

Sistem ini memiliki resource seperti ruang rapat yang dikelola oleh staf, daftar slot yang tersedia setiap hari, serta pemesanan yang dibuat dan dibatalkan oleh pengguna, dengan jaminan bahwa tidak ada dua pemesanan pada satu resource yang saling tumpang tindih. Jaminan ini tidak berasal dari kode aplikasi yang mencari konflik sebelum melakukan insert, karena dua request yang datang bersamaan akan sama-sama lolos. Jaminan ini berasal dari PostgreSQL: sebuah exclusion constraint menolak pemesanan kedua dari dua pemesanan yang tumpang tindih bagaimanapun cara keduanya tiba, lalu API mengubah penolakan tersebut menjadi `409 Conflict`.

Pada akhirnya, API ini akan:

- Mengizinkan siapa saja melihat daftar resource dan slot tersedianya untuk satu hari, serta hanya mengizinkan staf membuat dan mengedit resource, dengan [`@nestjs/authorization`](/security/authorization).
- Menerima waktu sebagai string ISO 8601 dengan offset, menyimpannya sebagai instant dalam UTC, dan mengembalikannya dalam UTC.
- Menolak pemesanan yang tumpang tindih dengan pemesanan lain menggunakan exclusion constraint PostgreSQL, yang tetap berlaku apa pun yang dilakukan aplikasi, dan membalas dengan 409.
- Mengizinkan pengguna membatalkan pemesanan hingga 24 jam sebelum dimulai, dengan satu update bersyarat.
- Membuktikan, dalam pengujian terhadap PostgreSQL, bahwa sepuluh pengguna yang berebut satu slot hanya menghasilkan tepat satu pemesanan.

Tutorial ini dimulai dari API pada [Membangun REST API dengan autentikasi JWT](/tutorials/rest-api-jwt-authentication), yang memasukkan pengguna menggunakan access token dan refresh token, memvalidasi request dengan Zod, serta menyimpan datanya di PostgreSQL melalui Drizzle. Tutorial ini tidak menjelaskan ulang bagian-bagian tersebut.

Berikut adalah endpoint-endpoint beserta bagian yang menambahkannya:

| Endpoint | Bagian |
| --- | --- |
| `POST /auth/sign-up`, `POST /auth/token`, `POST /auth/token/refresh`, `POST /auth/token/revoke`, `GET /me`, `GET /health/live`, `GET /health/ready` | [Mulai dari API JWT](/tutorials/booking-system#mulai-dari-api-jwt) |
| `GET /resources`, `GET /resources/:id`, `POST /resources`, `PATCH /resources/:id` | [Izinkan staf mengelola resource](/tutorials/booking-system#izinkan-staf-mengelola-resource) |
| `POST /bookings`, `GET /bookings`, `GET /bookings/:id` | [Memesan tanpa pemesanan ganda](/tutorials/booking-system#memesan-tanpa-pemesanan-ganda) |
| `GET /resources/:id/availability` | [Menampilkan daftar slot tersedia dalam satu hari](/tutorials/booking-system#daftar-slot-kosong-dalam-satu-hari) |
| `POST /bookings/:id/cancel` | [Membatalkan sebelum batas waktu](/tutorials/booking-system#batalkan-sebelum-batas-waktu) |

> info **Petunjuk** Aplikasi yang sudah selesai tersedia di GitHub sebagai [nestjs/example-booking-system](https://github.com/nestjs/example-booking-system), lengkap dengan pengujian dan workflow CI-nya.

#### Mulai dari API JWT

Buat proyek, lalu instal semua yang digunakan oleh tutorial ini. Ini adalah package dari tutorial JWT ditambah `@nestjs/authorization`:

```bash
$ npm i -g @nestjs/cli
$ nest new booking-api --minimal
$ cd booking-api
$ npm uninstall @nestjs/platform-express @types/express
$ npm i --save @nestjs/platform-node zod @nestjs/config @nestjs/drizzle drizzle-orm@rc pg @nestjs/authentication @nestjs/authorization @nestjs/throttler @nestjs/swagger @nestjs/terminus
$ npm i --save-dev drizzle-kit@rc @types/pg @nestjs/testing vitest vite
```

Kemudian ambil berkas-berkas berikut dari [tutorial JWT yang sudah selesai](/tutorials/rest-api-jwt-authentication#proses-masuk-pengguna-dengan-jwt), apa adanya:

- `src/config.ts`, `src/main.ts`, `drizzle.config.ts` dan `vitest.config.e2e.ts`
- semua yang ada di bawah `src/auth/`, `src/users/` dan `src/health/`
- `test/refresh-token.store.e2e-spec.ts`

Jangan sertakan `src/notes/` dan folder `drizzle/` dari tutorial JWT: migrasi pertama aplikasi ini berasal dari schema-nya sendiri, di bagian berikutnya. Ganti nama notes menjadi sistem pemesanan di tempat mana pun nama itu disebutkan: `realm` di `JwtAuth` dan judul dokumen OpenAPI di `main.ts`. Tambahkan skrip pengujian ke `package.json`:

```json
"test:e2e": "vitest run --config ./vitest.config.e2e.ts"
```

Terakhir, tambahkan URL basis data dan `JWT_SECRET` ke `.env`, seperti pada tutorial JWT, dengan basis data khusus untuk sistem pemesanan:

```bash
$ docker run -d --name booking-db -e POSTGRES_PASSWORD=booking -e POSTGRES_DB=booking -p 5432:5432 postgres:17
```

URL-nya dimasukkan ke `.env`, di samping signing secret:

```bash
DATABASE_URL=postgres://postgres:booking@localhost:5432/booking
# Generate with: openssl rand -base64 32
JWT_SECRET=
```

Staf dan orang yang memesan menggunakan sign-in yang sama, sehingga pengguna kini memiliki role:

```typescript
@@filename(src/users/user)
export type Role = 'customer' | 'staff';

export interface User {
  id: string;
  email: string;
  role: Role;
  createdAt: Date;
}
```

`UsersRepository` mengembalikannya bersama kolom-kolom lainnya:

```typescript
@@filename(src/users/users.repository)
// ...
const columns = { id: users.id, email: users.email, role: users.role, createdAt: users.createdAt };
```

Role tersebut tidak ada di dalam access token. `JwtAuth.validate()` memuat pengguna pada setiap request, sehingga mempromosikan pengguna menjadi staf, atau menurunkan pangkatnya, langsung berlaku pada request berikutnya.

#### Rancang schema

Seluruh schema berada dalam satu berkas. Pengguna dan refresh token berasal dari tutorial JWT, dengan tambahan role:

```typescript
@@filename(src/database/schema)
import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, jsonb, pgTable, text, time, timestamp, uuid } from 'drizzle-orm/pg-core';

// timestamptz: an instant, stored in UTC, whatever offset the client sent.
const at = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  role: text('role', { enum: ['customer', 'staff'] }).notNull().default('customer'),
  createdAt: at('created_at').notNull().defaultNow(),
});

export const resources = pgTable(
  'resources',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    // The IANA time zone of the opening hours, such as Europe/Warsaw.
    timeZone: text('time_zone').notNull(),
    // Local times of day, in `timeZone`.
    opensAt: time('opens_at').notNull(),
    closesAt: time('closes_at').notNull(),
    // The length of the slots that availability lists.
    slotMinutes: integer('slot_minutes').notNull(),
    active: boolean('active').notNull().default(true),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (table) => [check('resources_opens_before_closes', sql`${table.opensAt} < ${table.closesAt}`)],
);

export const bookings = pgTable(
  'bookings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    resourceId: uuid('resource_id')
      .notNull()
      .references(() => resources.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    // The booking is the half-open range [startsAt, endsAt).
    startsAt: at('starts_at').notNull(),
    endsAt: at('ends_at').notNull(),
    status: text('status', { enum: ['confirmed', 'cancelled'] }).notNull().default('confirmed'),
    createdAt: at('created_at').notNull().defaultNow(),
    cancelledAt: at('cancelled_at'),
  },
  (table) => [
    check('bookings_ends_after_starts', sql`${table.endsAt} > ${table.startsAt}`),
    index('bookings_user_id_starts_at_idx').on(table.userId, table.startsAt),
    // The exclusion constraint that prevents double bookings is in a custom migration.
  ],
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

export type Resource = typeof resources.$inferSelect;
export type Booking = typeof bookings.$inferSelect;
```

- **Waktu menggunakan kolom `timestamptz`.** Meskipun bernama demikian, `timestamp with time zone` tidak menyimpan zona waktu: ia menyimpan sebuah instant dalam UTC, dan mengonversi offset apa pun yang dikirim klien. Kolom `timestamp` biasa akan menyimpan `10:00` tanpa menyebutkan lokasinya, sehingga dua klien di zona berbeda akan mengartikannya sebagai instant yang berbeda.
- **Pemesanan adalah rentang setengah terbuka (half-open range) dari `startsAt` hingga `endsAt`**: mencakup waktu mulainya dan mengecualikan waktu berakhirnya. Pemesanan dari pukul 10:00 hingga 11:00 dan satu lagi dari pukul 11:00 hingga 12:00 tidak saling tumpang tindih, itulah yang dimaksud dengan pemesanan berurutan (back to back).
- **Resource menyimpan jam bukanya sebagai waktu lokal, beserta zona waktunya.** Sebuah ruang di Warsawa buka pukul 09:00 waktu Warsawa sepanjang tahun, yaitu pukul 08:00 UTC pada musim dingin dan 07:00 UTC pada musim panas. Menyimpan `08:00 UTC` akan menjadi salah selama setengah tahun.
- **Pemesanan yang dibatalkan tetap berada di tabel**, dengan sebuah status. Riwayatnya tetap tersimpan, dan constraint pada bagian berikutnya mengabaikannya.
- **`ends_at` harus setelah `starts_at`.** PostgreSQL menolak rentang yang waktu berakhirnya sebelum waktu mulainya, dan pemesanan berdurasi nol tidak akan tumpang tindih dengan apa pun.

Buat migrasi dan terapkan (lihat [Migrasi](/data/drizzle#migrasi)):

```bash
$ npx drizzle-kit generate --name=booking
$ npx drizzle-kit migrate
```

#### Cegah pemesanan ganda sepenuhnya

Cara yang paling umum untuk mencegah pemesanan ganda adalah di dalam service: cari pemesanan yang sudah dikonfirmasi pada resource yang tumpang tindih dengan pemesanan baru, lalu lakukan insert hanya jika tidak ada. Dua request untuk slot yang sama yang datang bersamaan akan sama-sama memeriksa, sama-sama tidak menemukan apa pun, dan sama-sama melakukan insert. Sebuah pengujian di akhir tutorial ini menjalankan sepuluh request semacam itu terhadap PostgreSQL: versi tersebut menerima antara lima hingga sepuluh pemesanan untuk satu slot, di setiap lima kali percobaan.

PostgreSQL dapat menegakkan aturan tersebut sendiri, dengan **exclusion constraint**. Unique constraint menyatakan bahwa tidak ada dua baris yang memiliki nilai sama; exclusion constraint menggeneralisasinya ke operator apa pun: tidak ada dua baris dari suatu resource yang boleh memiliki rentang waktu yang saling tumpang tindih. PostgreSQL memeriksanya pada setiap insert dan update, kode apa pun yang mengirimkannya, termasuk yang berjalan bersamaan, lalu menggagalkan statement yang akan melanggarnya.

Bahasa schema Drizzle tidak memiliki exclusion constraint, sehingga `drizzle-kit generate` tidak dapat membuatnya. Tulis secara manual dalam migrasi kustom. `--custom` membuat migrasi kosong yang dijalankan secara berurutan bersama migrasi hasil generate:

```bash
$ npx drizzle-kit generate --custom --name=no_double_bookings
```

Ganti isi berkas `drizzle/<timestamp>_no_double_bookings/migration.sql` yang baru dengan:

```sql
-- btree_gist lets a GiST index compare uuid columns with =.
CREATE EXTENSION IF NOT EXISTS btree_gist;
--> statement-breakpoint
-- No two confirmed bookings of one resource may overlap. tstzrange() builds
-- half-open ranges, [starts_at, ends_at), so back-to-back bookings don't.
ALTER TABLE bookings ADD CONSTRAINT bookings_no_overlap
  EXCLUDE USING gist (resource_id WITH =, tstzrange(starts_at, ends_at) WITH &&)
  WHERE (status = 'confirmed');
```

- **`resource_id WITH =, tstzrange(starts_at, ends_at) WITH &&`** artinya: dua baris berkonflik ketika resource-nya sama dan rentang waktunya saling tumpang tindih (`&&`). Pemesanan pada resource yang berbeda tidak pernah berkonflik.
- **`tstzrange(starts_at, ends_at)`** membentuk rentang dari kedua kolom tersebut, sehingga tabel dan kode tetap bekerja dengan timestamp biasa. Batas default-nya adalah `[)`, yaitu rentang setengah terbuka: pemesanan berurutan diperbolehkan.
- **`WHERE (status = 'confirmed')`** membatasi constraint hanya pada pemesanan yang sudah dikonfirmasi. Pemesanan yang dibatalkan tidak lagi menahan slotnya, dan pemesanan baru boleh tumpang tindih dengannya.
- **`btree_gist`** diperlukan karena constraint ini ditegakkan oleh indeks GiST, dan GiST tidak dapat membandingkan nilai `uuid` dengan `=` tanpanya. Ekstensi ini sudah tersedia bersama PostgreSQL. Indeks constraint ini juga melayani query ketersediaan pada bagian selanjutnya.
- **Komentar `statement-breakpoint`** memisahkan kedua statement tersebut, seperti pada migrasi yang dibuat oleh `drizzle-kit`.

Terapkan migrasi tersebut. `drizzle-kit` tidak membaca migrasi kustom, sehingga ia tidak mengetahui adanya constraint ini, dan tidak akan membuat migrasi yang menghapusnya:

```bash
$ npx drizzle-kit migrate
$ npx drizzle-kit generate
No schema changes, nothing to migrate
```

#### Izinkan staf mengelola resource

[`@nestjs/authorization`](/security/authorization) menyatakan izin sebagai **policy**, yaitu class yang method-nya menjawab "bolehkah pengguna ini melakukan ini?". Daftarkan module-nya tepat setelah `AuthenticationModule`: keduanya mendaftarkan global guard, dan milik authorization memerlukan pengguna yang ditetapkan oleh authentication. Bersama feature module sistem pemesanan, root module-nya adalah:

```typescript
@@filename(src/app.module)
import { Module, StandardSchemaValidationPipe } from '@nestjs/common';
import { APP_GUARD, APP_PIPE } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AuthenticationModule } from '@nestjs/authentication';
import { AuthorizationModule } from '@nestjs/authorization';
import { DrizzleModule } from '@nestjs/drizzle';
import { createObserveModule } from '@nestjs/observe';
import { ThrottlerGuard, ThrottlerModule, minutes, normalizeIp } from '@nestjs/throttler';
import { drizzle } from 'drizzle-orm/node-postgres';
import { accountEmail } from './auth/account-email.js';
import { AuthModule } from './auth/auth.module.js';
import { BookingsModule } from './bookings/bookings.module.js';
import { envSchema, type Env } from './config.js';
import { HealthModule } from './health/health.module.js';
import { ResourcesModule } from './resources/resources.module.js';
import { UsersModule } from './users/users.module.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
  imports: [
    // First, so it shuts down last and still sends what the other modules did.
    ObserveModule.forRoot({
      // Empty until `npx @nestjs/observe link` writes the key pair into .env: the SDK then sends nothing.
      appKey: process.env.OBSERVE_APP_KEY ?? '',
      appSecret: process.env.OBSERVE_APP_SECRET ?? '',
      serviceId: 'booking-api',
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
          issuer: 'booking-api',
          audience: 'booking-api',
          ttl: '15m',
        },
        refreshToken: { ttl: '30d', absoluteTtl: '90d' },
      }),
    }),
    // After AuthenticationModule: its guard reads the user that authentication sets.
    AuthorizationModule.forRoot(),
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
    ResourcesModule,
    BookingsModule,
    HealthModule,
  ],
  providers: [
    { provide: APP_PIPE, useClass: StandardSchemaValidationPipe },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule {}
```

Authorization guard **menolak secara default**: sebuah route hanya berjalan jika ia mendeklarasikan siapa yang boleh memanggilnya, dengan `@Can()` untuk pemeriksaan policy, `@Can.Anyone()` untuk pemanggil mana pun yang diloloskan authentication, atau `@Public()`, yang dihitung sebagai `@Can.Anyone()`. Route dari tutorial JWT di bawah `/auth` dan `/health` sudah `@Public()`. `GET /me` diperuntukkan bagi pengguna mana pun yang sudah masuk:

```typescript
@@filename(src/users/me.controller)
import { Controller, Get } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import type { User } from './user.js';

@Can.Anyone()
@Controller('me')
export class MeController {
  @Get()
  me(@CurrentUser() user: User) {
    return user;
  }
}
```

Policy untuk resource memiliki satu kemampuan, yaitu mengelolanya. Parameter pengguna menerima `null`, yaitu tamu, sehingga guard dapat memanggilnya pada route mana pun:

```typescript
@@filename(src/resources/resource.policy)
import { Policy } from '@nestjs/authorization';
import type { User } from '../users/user.js';

@Policy()
export class ResourcePolicy {
  // `null` is a guest.
  manage(user: User | null) {
    return user?.role === 'staff';
  }
}
```

Request schema, termasuk query string untuk route ketersediaan yang ditambahkan pada bagian selanjutnya:

```typescript
@@filename(src/resources/resources.schemas)
import { z } from 'zod';

const name = z.string().trim().min(1).max(200);
// Any IANA time zone the runtime knows, such as Europe/Warsaw.
const timeZone = z.string().refine(isTimeZone, 'Unknown time zone');
// A local time of day, HH:MM.
const timeOfDay = z.iso.time({ precision: -1 });
const slotMinutes = z.number().int().min(5).max(480);

export const createResourceSchema = z
  .object({ name, timeZone, opensAt: timeOfDay, closesAt: timeOfDay, slotMinutes })
  .refine((r) => r.opensAt < r.closesAt, { message: 'Must be after opensAt', path: ['closesAt'] });
export type CreateResourceDto = z.infer<typeof createResourceSchema>;

// The time zone and opening hours stay as created: changing them would leave
// existing bookings outside the hours.
export const updateResourceSchema = z.object({ name, slotMinutes, active: z.boolean() }).partial();
export type UpdateResourceDto = z.infer<typeof updateResourceSchema>;

export const availabilityQuerySchema = z.object({
  // A day in the resource's time zone.
  date: z.iso.date(),
});
export type AvailabilityQuery = z.infer<typeof availabilityQuerySchema>;

function isTimeZone(value: string): boolean {
  // Names only: PostgreSQL reads an offset such as +01:00 the POSIX way, with the sign flipped.
  if (/^[+-]/.test(value)) {
    return false;
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}
```

`isTimeZone()` menanyakan database zona waktu milik runtime, yang menerima nama IANA, aliasnya, dan `UTC`. `Intl.supportedValuesOf('timeZone')` tampak seperti daftar yang paling jelas untuk diperiksa, tetapi hanya menyimpan nama kanonis dan mengecualikan `UTC`. Runtime juga menerima offset seperti `+01:00`, yang dibaca oleh `AT TIME ZONE` milik PostgreSQL sebagai offset POSIX dengan arah timur dan barat terbalik: ruangan yang dibuat dengan `+01:00` akan buka dua jam meleset tanpa error, sehingga offset ditolak.

```typescript
@@filename(src/resources/resources.service)
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { resources, type Resource } from '../database/schema.js';
import type { CreateResourceDto, UpdateResourceDto } from './resources.schemas.js';

@Injectable()
export class ResourcesService {
  constructor(@InjectDrizzle() private readonly db: NodePgDatabase) {}

  findAll(): Promise<Resource[]> {
    return this.db.select().from(resources).where(eq(resources.active, true)).orderBy(asc(resources.name)).limit(100);
  }

  async findOne(id: string): Promise<Resource> {
    const [resource] = await this.db
      .select()
      .from(resources)
      .where(and(eq(resources.id, id), eq(resources.active, true)));
    return resource ?? notFound();
  }

  async create(dto: CreateResourceDto): Promise<Resource> {
    const [resource] = await this.db.insert(resources).values(dto).returning();
    return resource;
  }

  async update(id: string, dto: UpdateResourceDto): Promise<Resource> {
    const [resource] = await this.db.update(resources).set(dto).where(eq(resources.id, id)).returning();
    return resource ?? notFound();
  }
}

function notFound(): never {
  throw new NotFoundException('Resource not found');
}
```

Resource dinonaktifkan alih-alih dihapus, karena pemesanan merujuk kepadanya. Route baca bersifat `@Public()`, dan route tulis memeriksa policy sebelum handler berjalan. Tamu mendapatkan 401, yang meminta mereka untuk masuk, dan pengguna yang sudah masuk tetapi bukan staf mendapatkan 403, yang menyatakan bahwa masuk tidak akan membantu:

```typescript
@@filename(src/resources/resources.controller)
import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { ApiSecurity } from '@nestjs/swagger';
import { z } from 'zod';
import { ResourcePolicy } from './resource.policy.js';
import {
  createResourceSchema,
  updateResourceSchema,
  type CreateResourceDto,
  type UpdateResourceDto,
} from './resources.schemas.js';
import { ResourcesService } from './resources.service.js';

const resourceId = { schema: z.uuid() };

@Controller('resources')
export class ResourcesController {
  constructor(private readonly resourcesService: ResourcesService) {}

  @Public()
  @ApiSecurity({})
  @Get()
  findAll() {
    return this.resourcesService.findAll();
  }

  @Public()
  @ApiSecurity({})
  @Get(':id')
  findOne(@Param('id', resourceId) id: string) {
    return this.resourcesService.findOne(id);
  }

  @Can(ResourcePolicy, 'manage')
  @Post()
  create(@Body({ schema: createResourceSchema }) dto: CreateResourceDto) {
    return this.resourcesService.create(dto);
  }

  @Can(ResourcePolicy, 'manage')
  @Patch(':id')
  update(@Param('id', resourceId) id: string, @Body({ schema: updateResourceSchema }) dto: UpdateResourceDto) {
    return this.resourcesService.update(id, dto);
  }
}
```

Daftarkan policy sebagai provider di dalam module-nya; module authorization menemukannya di sana:

```typescript
@@filename(src/resources/resources.module)
import { Module } from '@nestjs/common';
import { ResourcePolicy } from './resource.policy.js';
import { ResourcesController } from './resources.controller.js';
import { ResourcesService } from './resources.service.js';

@Module({
  controllers: [ResourcesController],
  providers: [ResourcesService, ResourcePolicy],
})
export class ResourcesModule {}
```

Pendaftaran membuat pelanggan. Promosikan anggota staf pertama di database (mulai saat itu, layar admin buatan Anda sendiri dapat melakukannya):

```bash
$ docker exec booking-db psql -U postgres -d booking -c "UPDATE users SET role = 'staff' WHERE email = 'sam@example.com'"
```

#### Memesan tanpa pemesanan ganda

Sebuah request pemesanan menyebutkan resource dan dua titik waktu. Setiap titik waktu harus membawa offset, `Z` untuk UTC atau seperti `+01:00`. Waktu tanpa offset, seperti `2026-12-01T10:00:00`, berarti titik waktu yang berbeda di setiap zona waktu, sehingga menghasilkan 400 alih-alih menebak:

```typescript
@@filename(src/bookings/bookings.schemas)
import { z } from 'zod';

// An instant with an explicit offset, such as 2026-12-01T10:00:00+01:00 or ...Z.
// A local time without one ("10:00 where?") is a 400.
const instant = z.iso.datetime({ offset: true }).transform((value) => new Date(value));

export const createBookingSchema = z
  .object({ resourceId: z.uuid(), startsAt: instant, endsAt: instant })
  .refine((b) => b.endsAt > b.startsAt, { message: 'Must be after startsAt', path: ['endsAt'] });
export type CreateBookingDto = z.infer<typeof createBookingSchema>;
```

Handler menerima objek `Date`, yaitu output dari schema. Dokumen OpenAPI mendeskripsikan inputnya sebagai string dalam format `date-time`.

Ketika sebuah insert melanggar constraint, PostgreSQL menggagalkannya dengan SQLSTATE `23P01`, `exclusion_violation`, dan menyebutkan nama constraint tersebut. Drizzle membungkus error dari driver dalam `DrizzleQueryError`, yang pesannya berupa query yang gagal, dan menyimpan `DatabaseError` dari driver sebagai `cause`-nya:

```typescript
@@filename(src/database/errors)
import { DrizzleQueryError } from 'drizzle-orm';
import { DatabaseError } from 'pg';

/** Whether a query failed because it would have violated the named exclusion constraint. */
export function isExclusionViolation(error: unknown, constraint: string): boolean {
  // Drizzle wraps the driver's error: the PostgreSQL error is its `cause`.
  const cause = error instanceof DrizzleQueryError ? error.cause : error;
  // 23P01 is exclusion_violation.
  return cause instanceof DatabaseError && cause.code === '23P01' && cause.constraint === constraint;
}
```

Service menyisipkan pemesanan, dan mengubah satu error tersebut menjadi 409:

```typescript
@@filename(src/bookings/bookings.service)
import { ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, eq, gt, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { isExclusionViolation } from '../database/errors.js';
import { bookings, resources, type Booking } from '../database/schema.js';
import type { CreateBookingDto } from './bookings.schemas.js';

@Injectable()
export class BookingsService {
  constructor(@InjectDrizzle() private readonly db: NodePgDatabase) {}

  async create(userId: string, { resourceId, startsAt, endsAt }: CreateBookingDto): Promise<Booking> {
    // A time of day in the resource's time zone.
    const local = (instant: Date) => sql`(${instant}::timestamptz AT TIME ZONE ${resources.timeZone})`;
    try {
      // One statement: inserts the booking only if the resource is active and the
      // booking fits its opening hours. The exclusion constraint does the rest.
      const [booking] = await this.db
        .insert(bookings)
        .select((qb) =>
          qb
            .select({
              resourceId: resources.id,
              userId: sql`${userId}::uuid`.as('user_id'),
              startsAt: sql`${startsAt}::timestamptz`.as('starts_at'),
              endsAt: sql`${endsAt}::timestamptz`.as('ends_at'),
            })
            .from(resources)
            .where(
              and(
                eq(resources.id, resourceId),
                eq(resources.active, true),
                sql`${startsAt}::timestamptz > now()`,
                sql`${local(startsAt)}::date = ${local(endsAt)}::date`,
                sql`${local(startsAt)}::time >= ${resources.opensAt}`,
                sql`${local(endsAt)}::time <= ${resources.closesAt}`,
              ),
            )
            // Locks the resource's row: bookings of one resource take turns.
            .for('no key update'),
        )
        .returning();
      return booking ?? (await this.refuseBooking(resourceId));
    } catch (error) {
      if (isExclusionViolation(error, 'bookings_no_overlap')) {
        throw new ConflictException('The resource is already booked at that time');
      }
      throw error;
    }
  }

  findUpcoming(userId: string): Promise<Booking[]> {
    return this.db
      .select()
      .from(bookings)
      .where(and(eq(bookings.userId, userId), gt(bookings.endsAt, sql`now()`)))
      .orderBy(asc(bookings.startsAt))
      .limit(100);
  }

  async findOne(userId: string, id: string): Promise<Booking> {
    const [booking] = await this.db.select().from(bookings).where(this.owned(userId, id));
    if (!booking) {
      throw new NotFoundException('Booking not found');
    }
    return booking;
  }

  private owned(userId: string, id: string) {
    return and(eq(bookings.id, id), eq(bookings.userId, userId));
  }

  /** Why the insert added no row: 404 for an unknown resource, 422 for times that don't fit. */
  private async refuseBooking(resourceId: string): Promise<never> {
    const [resource] = await this.db
      .select({ id: resources.id })
      .from(resources)
      .where(and(eq(resources.id, resourceId), eq(resources.active, true)));
    if (!resource) {
      throw new NotFoundException('Resource not found');
    }
    throw new UnprocessableEntityException('A booking must start in the future, within the opening hours of one day');
  }
}
```

- **Tidak ada pemeriksaan pemesanan yang tumpang tindih di dalam kode.** Insert akan commit atau gagal pada constraint, dan `catch` mengubah kegagalan itu menjadi 409, yang memberi tahu klien bahwa slot sudah diambil dan slot lain mungkin masih kosong. Error database lainnya tetap menjadi 500.
- **Insert tersebut adalah `INSERT ... SELECT` dari baris resource.** Ia menyisipkan pemesanan hanya ketika resource aktif, pemesanan dimulai di masa mendatang, dan sesuai dengan jam buka satu hari lokal, sehingga tidak ada pembacaan sebelum penulisan. `AT TIME ZONE` mengonversi setiap titik waktu ke waktu lokal resource dengan offset yang berlaku pada tanggal tersebut, sehingga jam buka bermakna sama pada musim panas maupun musim dingin.
- **`SELECT` mengunci baris resource** (`FOR NO KEY UPDATE`), sehingga pemesanan untuk satu resource dilakukan bergiliran; pemesanan untuk resource yang berbeda tidak saling menunggu. Constraint saja sudah menjaga data tetap benar, tetapi dua insert yang berjalan bersamaan dapat saling menunggu pemeriksaan satu sama lain, yang diselesaikan PostgreSQL setelah deadlock timeout-nya (satu detik secara default) dengan membatalkan salah satunya dengan `40P01`, `deadlock detected`. Tanpa kunci tersebut, hal itu terjadi pada 4 dari 100 percobaan pengujian sepuluh pengguna, sebagai 500. Dengan kunci tersebut, pemesanan kedua menunggu pemesanan pertama commit, lalu langsung gagal pada constraint. Kunci hanya ditahan selama satu pernyataan.
- **Tidak ada baris yang disisipkan berarti 404 atau 422.** `refuseBooking()` membedakan resource yang tidak dikenal atau tidak aktif (404) dari waktu yang tidak sesuai (422, request valid yang tidak dapat dijalankan server).

Setiap pengguna yang sudah masuk dapat memesan, dan hanya melihat pemesanannya sendiri:

```typescript
@@filename(src/bookings/bookings.controller)
import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { z } from 'zod';
import { createBookingSchema, type CreateBookingDto } from './bookings.schemas.js';
import { BookingsService } from './bookings.service.js';

const bookingId = { schema: z.uuid() };

// Any signed-in user books, and sees only their own bookings.
@Can.Anyone()
@Controller('bookings')
export class BookingsController {
  constructor(private readonly bookingsService: BookingsService) {}

  @Post()
  create(@CurrentUser('id') userId: string, @Body({ schema: createBookingSchema }) dto: CreateBookingDto) {
    return this.bookingsService.create(userId, dto);
  }

  @Get()
  findUpcoming(@CurrentUser('id') userId: string) {
    return this.bookingsService.findUpcoming(userId);
  }

  @Get(':id')
  findOne(@CurrentUser('id') userId: string, @Param('id', bookingId) id: string) {
    return this.bookingsService.findOne(userId, id);
  }
}
```

Module pemesanan mendaftarkan controller dan service:

```typescript
@@filename(src/bookings/bookings.module)
import { Module } from '@nestjs/common';
import { BookingsController } from './bookings.controller.js';
import { BookingsService } from './bookings.service.js';

@Module({
  controllers: [BookingsController],
  providers: [BookingsService],
})
export class BookingsModule {}
```

#### Daftar slot kosong dalam satu hari

Sebelum memesan, pengguna ingin melihat apa yang tersedia. Slot sebuah resource untuk satu hari adalah jam bukanya yang dipotong menjadi beberapa bagian sepanjang `slotMinutes`, dan sebuah slot kosong ketika tidak ada pemesanan terkonfirmasi yang tumpang tindih dengannya. PostgreSQL menghitung seluruh daftar dalam satu query: `generate_series()` menghasilkan slot-slot, dan `NOT EXISTS` membuang slot yang tumpang tindih dengan pemesanan, menggunakan pengujian tumpang tindih yang sama dengan constraint. Tambahkan method ini ke `ResourcesService`:

```typescript
@@filename(src/resources/resources.service)
import { and, asc, eq, sql } from 'drizzle-orm';
import { bookings, resources, type Resource } from '../database/schema.js';
// ...

export interface Slot {
  startsAt: Date;
  endsAt: Date;
}

@Injectable()
export class ResourcesService {
  // ...

  /** The free slots of one day, in the resource's time zone, that haven't started yet. */
  async availability(id: string, date: string): Promise<Slot[]> {
    const { timeZone, opensAt, closesAt, slotMinutes } = await this.findOne(id);
    const length = sql`make_interval(mins => ${slotMinutes})`;
    // The day's opening and closing times, as instants. AT TIME ZONE applies the
    // offset that is valid on that date, so a day with a DST change is right too.
    const opens = sql`(${date}::date + ${opensAt}::time) AT TIME ZONE ${timeZone}`;
    const closes = sql`(${date}::date + ${closesAt}::time) AT TIME ZONE ${timeZone}`;
    const slot = sql`slot`;

    return this.db
      .select({
        startsAt: sql`${slot}`.mapWith(bookings.startsAt),
        endsAt: sql`${slot} + ${length}`.mapWith(bookings.endsAt),
      })
      .from(sql`generate_series(${opens}, ${closes} - ${length}, ${length}) AS slot`)
      .where(
        and(
          sql`${slot} > now()`,
          // The same rule as the exclusion constraint: confirmed bookings, half-open ranges.
          sql`NOT EXISTS (
            SELECT 1 FROM ${bookings}
            WHERE ${bookings.resourceId} = ${id}
              AND ${bookings.status} = 'confirmed'
              AND tstzrange(${bookings.startsAt}, ${bookings.endsAt}) && tstzrange(${slot}, ${slot} + ${length})
          )`,
        ),
      )
      .orderBy(slot);
  }
}
```

- **Hari yang dimaksud adalah hari pada zona waktu resource.** `2026-12-01` ditambah `09:00`, pada `Europe/Warsaw`, adalah 08:00 UTC; pada bulan Juli, ekspresi yang sama menghasilkan 07:00 UTC. Pada hari ketika jam berubah, deretnya tetap berjalan dari jam buka hingga jam tutup.
- **`mapWith(bookings.startsAt)`** mendekode kolom hasil perhitungan dengan cara yang sama seperti Drizzle mendekode kolom `timestamptz`, sehingga slot berupa objek `Date`, seperti setiap waktu lain yang dikembalikan API.
- **Query dapat menggunakan index milik constraint.** Query ini memfilter berdasarkan resource, status, dan ekspresi rentang yang sama dengan `bookings_no_overlap`, sehingga PostgreSQL dapat mencari pemesanan di dalam index tersebut.
- **Slot kosong adalah petunjuk, bukan reservasi.** Di antara menampilkan daftar dan memesan, orang lain bisa mengambilnya, dan pemesanan tersebut kemudian akan mendapatkan 409. Itulah constraint yang menjalankan tugasnya; klien cukup menampilkan ulang daftar slot.

Route ini bersifat publik, seperti bagian katalog lainnya:

```typescript
@@filename(src/resources/resources.controller)
import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
// ...
import {
  availabilityQuerySchema,
  createResourceSchema,
  updateResourceSchema,
  type AvailabilityQuery,
  type CreateResourceDto,
  type UpdateResourceDto,
} from './resources.schemas.js';
// ...

  @Public()
  @ApiSecurity({})
  @Get(':id/availability')
  async availability(
    @Param('id', resourceId) id: string,
    @Query({ schema: availabilityQuerySchema }) { date }: AvailabilityQuery,
  ) {
    return { date, slots: await this.resourcesService.availability(id, date) };
  }
```

#### Batalkan sebelum batas waktu

Pengguna dapat membatalkan pemesanan hingga 24 jam sebelum dimulai. Seperti setiap perubahan status dalam aplikasi ini, pembatalan adalah satu `UPDATE` bersyarat: ia mengubah pemesanan hanya jika pemesanan tersebut milik pengguna, masih berstatus terkonfirmasi, dan dimulai lebih dari 24 jam dari sekarang, diukur berdasarkan jam database. Tambahkan ke `BookingsService`:

```typescript
@@filename(src/bookings/bookings.service)
// ...

/** How long before its start a booking can still be cancelled. */
const CANCELLATION_CUTOFF = '24 hours';

@Injectable()
export class BookingsService {
  // ...

  /** The owner cancels a confirmed booking, up to the cutoff before it starts. */
  async cancel(userId: string, id: string): Promise<Booking> {
    // Conditional, and on the database's clock: of two cancellations, or one at
    // the moment of the cutoff, the WHERE clause decides.
    const [booking] = await this.db
      .update(bookings)
      .set({ status: 'cancelled', cancelledAt: sql`now()` })
      .where(
        and(
          this.owned(userId, id),
          eq(bookings.status, 'confirmed'),
          sql`${bookings.startsAt} > now() + ${CANCELLATION_CUTOFF}::interval`,
        ),
      )
      .returning();
    return booking ?? (await this.refuseCancel(userId, id));
  }

  // ...

  /** Why the cancellation changed nothing: 404 if the booking isn't theirs, 409 otherwise. */
  private async refuseCancel(userId: string, id: string): Promise<never> {
    const { status } = await this.findOne(userId, id);
    if (status === 'cancelled') {
      throw new ConflictException('Booking is already cancelled');
    }
    throw new ConflictException(`Bookings can't be cancelled less than ${CANCELLATION_CUTOFF} before they start`);
  }
}
```

Sebuah service yang membaca pemesanan, memeriksa status dan waktu mulainya di JavaScript, lalu menyimpannya akan memiliki celah di antara pemeriksaan dan penulisan. Di sini klausa `WHERE` adalah pemeriksaannya. Begitu status menjadi `cancelled`, constraint tidak lagi menghitung pemesanan tersebut, sehingga slotnya langsung bebas untuk orang lain pada saat yang sama.

Membatalkan berarti mengubah pemesanan yang sudah ada, sehingga mengembalikan 200, bukan 201:

```typescript
@@filename(src/bookings/bookings.controller)
import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
// ...

  @Post(':id/cancel')
  @HttpCode(200)
  cancel(@CurrentUser('id') userId: string, @Param('id', bookingId) id: string) {
    return this.bookingsService.cancel(userId, id);
  }
```

#### Cobalah

Jalankan aplikasi:

```bash
$ npm run start:dev
```

Tanggal-tanggal di bawah ini berada di masa mendatang saat sesi ini direkam; gunakan tanggal setelah hari ini, dan tanggal besok untuk contoh terakhir. Daftarkan seorang pengguna dan seorang anggota staf, lalu promosikan anggota staf seperti yang ditunjukkan di atas. Token mereka tetap berfungsi setelah promosi, karena peran dibaca pada setiap request (token dan isi response dipersingkat di sini dan di bawah):

```bash
$ curl localhost:3000/auth/sign-up --json '{"email":"ada@example.com","password":"correct horse battery"}'
{"accessToken":"eyJhbGciOiJIUzI1NiIs...","refreshToken":"...","expiresIn":900}
$ ADA="Authorization: Bearer eyJhbGciOiJIUzI1NiIs..."
$ SAM="Authorization: Bearer eyJhbGciOiJIUzI1NiIs..."
```

Hanya staf yang menambahkan resource. Ruangan ini berada di Warsawa, buka dari 09:00 hingga 17:00 waktu setempat, dalam slot satu jam:

```bash
$ curl localhost:3000/resources -H "$ADA" --json '{"name":"Room A","timeZone":"Europe/Warsaw","opensAt":"09:00","closesAt":"17:00","slotMinutes":60}'
{"message":"Forbidden","statusCode":403}
$ curl localhost:3000/resources -H "$SAM" --json '{"name":"Room A","timeZone":"Europe/Warsaw","opensAt":"09:00","closesAt":"17:00","slotMinutes":60}'
{"id":"8bc932f4-1aa4-4ba1-a16d-0dca819ef5c8","name":"Room A","timeZone":"Europe/Warsaw","opensAt":"09:00:00","closesAt":"17:00:00","slotMinutes":60,"active":true,"createdAt":"2026-11-19T22:06:06.275Z"}
```

Tanggal 1 Desember adalah hari musim dingin di Warsawa, satu jam lebih cepat dari UTC, sehingga delapan slot ruangan tersebut berjalan dari 08:00 hingga 16:00 UTC:

```bash
$ curl "localhost:3000/resources/8bc932f4-1aa4-4ba1-a16d-0dca819ef5c8/availability?date=2026-12-01"
{"date":"2026-12-01","slots":[{"startsAt":"2026-12-01T08:00:00.000Z","endsAt":"2026-12-01T09:00:00.000Z"},{"startsAt":"2026-12-01T09:00:00.000Z","endsAt":"2026-12-01T10:00:00.000Z"},...,{"startsAt":"2026-12-01T15:00:00.000Z","endsAt":"2026-12-01T16:00:00.000Z"}]}
```

Ada memesan pukul 10:00 hingga 11:00 waktu Warsawa, beserta offset-nya. Response memiliki titik waktu yang sama, dalam UTC:

```bash
$ curl localhost:3000/bookings -H "$ADA" --json '{"resourceId":"8bc932f4-1aa4-4ba1-a16d-0dca819ef5c8","startsAt":"2026-12-01T10:00:00+01:00","endsAt":"2026-12-01T11:00:00+01:00"}'
{"id":"f30a70ac-eec9-4f60-920d-2bd86f603e31","resourceId":"8bc932f4-1aa4-4ba1-a16d-0dca819ef5c8","userId":"d0276247-b9ac-4830-a774-fdb5f452f03c","startsAt":"2026-12-01T09:00:00.000Z","endsAt":"2026-12-01T10:00:00.000Z","status":"confirmed","createdAt":"2026-11-19T22:06:46.343Z","cancelledAt":null}
```

Sam tidak dapat memesan setengah jam di dalamnya, tetapi dapat memesan jam berikutnya, yang dimulai tepat saat pemesanan Ada berakhir. Waktu tanpa offset menghasilkan 400, dan pemesanan yang dimulai sebelum ruangan buka menghasilkan 422:

```bash
$ curl localhost:3000/bookings -H "$SAM" --json '{"resourceId":"8bc932f4-1aa4-4ba1-a16d-0dca819ef5c8","startsAt":"2026-12-01T09:30:00Z","endsAt":"2026-12-01T10:30:00Z"}'
{"message":"The resource is already booked at that time","error":"Conflict","statusCode":409}
$ curl localhost:3000/bookings -H "$SAM" --json '{"resourceId":"8bc932f4-1aa4-4ba1-a16d-0dca819ef5c8","startsAt":"2026-12-01T10:00:00Z","endsAt":"2026-12-01T11:00:00Z"}'
{"id":"db5a86fc-3015-4f22-8106-33b0f013dfce",...,"startsAt":"2026-12-01T10:00:00.000Z","endsAt":"2026-12-01T11:00:00.000Z","status":"confirmed",...}
$ curl localhost:3000/bookings -H "$SAM" --json '{"resourceId":"8bc932f4-1aa4-4ba1-a16d-0dca819ef5c8","startsAt":"2026-12-01T12:00:00","endsAt":"2026-12-01T13:00:00"}'
{"message":["startsAt: Invalid ISO datetime","endsAt: Invalid ISO datetime"],"error":"Bad Request","statusCode":400}
$ curl localhost:3000/bookings -H "$SAM" --json '{"resourceId":"8bc932f4-1aa4-4ba1-a16d-0dca819ef5c8","startsAt":"2026-12-01T07:00:00Z","endsAt":"2026-12-01T09:00:00Z"}'
{"message":"A booking must start in the future, within the opening hours of one day","error":"Unprocessable Entity","statusCode":422}
```

Dua jam yang sudah dipesan menghilang dari daftar slot kosong. Pada 28 Maret 2027, hari ketika Polandia memajukan jamnya, ruangan yang sama buka pada 07:00 UTC:

```bash
$ curl "localhost:3000/resources/8bc932f4-1aa4-4ba1-a16d-0dca819ef5c8/availability?date=2026-12-01"
{"date":"2026-12-01","slots":[{"startsAt":"2026-12-01T08:00:00.000Z","endsAt":"2026-12-01T09:00:00.000Z"},{"startsAt":"2026-12-01T11:00:00.000Z","endsAt":"2026-12-01T12:00:00.000Z"},...]}
$ curl "localhost:3000/resources/8bc932f4-1aa4-4ba1-a16d-0dca819ef5c8/availability?date=2027-03-28"
{"date":"2027-03-28","slots":[{"startsAt":"2027-03-28T07:00:00.000Z","endsAt":"2027-03-28T08:00:00.000Z"},...,{"startsAt":"2027-03-28T14:00:00.000Z","endsAt":"2027-03-28T15:00:00.000Z"}]}
```

Ada membatalkan pemesanannya. Sam mendapatkan 404 untuk itu, sama seperti untuk pemesanan yang tidak ada, dan pemesanan hanya dapat dibatalkan sekali. Jamnya langsung kosong kembali:

```bash
$ curl -X POST localhost:3000/bookings/f30a70ac-eec9-4f60-920d-2bd86f603e31/cancel -H "$SAM"
{"message":"Booking not found","error":"Not Found","statusCode":404}
$ curl -X POST localhost:3000/bookings/f30a70ac-eec9-4f60-920d-2bd86f603e31/cancel -H "$ADA"
{"id":"f30a70ac-eec9-4f60-920d-2bd86f603e31",...,"status":"cancelled","createdAt":"2026-11-19T22:06:46.343Z","cancelledAt":"2026-11-19T22:07:12.645Z"}
$ curl -X POST localhost:3000/bookings/f30a70ac-eec9-4f60-920d-2bd86f603e31/cancel -H "$ADA"
{"message":"Booking is already cancelled","error":"Conflict","statusCode":409}
$ curl localhost:3000/bookings -H "$SAM" --json '{"resourceId":"8bc932f4-1aa4-4ba1-a16d-0dca819ef5c8","startsAt":"2026-12-01T09:30:00Z","endsAt":"2026-12-01T10:00:00Z"}'
{"id":"32d1c620-05b3-4239-82b5-e0b4cbf45b99",...,"startsAt":"2026-12-01T09:30:00.000Z","endsAt":"2026-12-01T10:00:00.000Z","status":"confirmed",...}
```

Pemesanan untuk besok pagi sudah melewati batas waktu segera setelah dibuat:

```bash
$ curl localhost:3000/bookings -H "$ADA" --json '{"resourceId":"8bc932f4-1aa4-4ba1-a16d-0dca819ef5c8","startsAt":"2026-11-20T10:00:00+01:00","endsAt":"2026-11-20T11:00:00+01:00"}'
{"id":"dc96c803-b64d-4c17-acf2-385b4c860a9c",...,"startsAt":"2026-11-20T09:00:00.000Z","endsAt":"2026-11-20T10:00:00.000Z","status":"confirmed",...}
$ curl -X POST localhost:3000/bookings/dc96c803-b64d-4c17-acf2-385b4c860a9c/cancel -H "$ADA"
{"message":"Bookings can't be cancelled less than 24 hours before they start","error":"Conflict","statusCode":409}
```

#### Uji coba

Jaminan yang penting di sini berkaitan dengan konkurensi, dan database dalam proses seperti PGlite hanya memiliki satu koneksi, sehingga request tidak pernah benar-benar saling berlomba. Oleh karena itu pengujian ini berjalan terhadap server PostgreSQL sungguhan, melalui connection pool, dengan `app.inject()` yang mengirim request secara bersamaan. Migrasi, termasuk migrasi kustom, menyiapkan database:

```typescript
@@filename(test/bookings.e2e-spec)
import { fileURLToPath } from 'node:url';
import { PasswordHasher } from '@nestjs/authentication';
import { getDrizzleToken } from '@nestjs/drizzle';
import { NodeAdapter, type NestNodeApplication } from '@nestjs/platform-node';
import { Test } from '@nestjs/testing';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { AppModule } from '../src/app.module.js';
import { bookings, users } from '../src/database/schema.js';
import type { Role } from '../src/users/user.js';

// A real PostgreSQL with a pool, so concurrent bookings really race.
const url = process.env.TEST_DATABASE_URL;

// Three days from now, in UTC: in the future, and past the cancellation cutoff.
const day = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
const at = (time: string) => `${day}T${time}:00Z`;

describe.skipIf(!url)('Booking API (e2e)', () => {
  const db = drizzle({ client: new Pool({ connectionString: url, max: 20 }) });
  let app: NestNodeApplication;

  beforeAll(async () => {
    await migrate(db, { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
    await db.execute(sql`TRUNCATE users, resources, bookings, refresh_tokens CASCADE`);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(getDrizzleToken())
      .useValue(db)
      // scrypt at the default cost takes 128 MiB and a few hundred ms per hash.
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .compile();
    app = moduleRef.createNestApplication<NestNodeApplication>(new NodeAdapter());
    await app.init();
  });

  afterAll(() => app.close()); // closes the pool too

  let clients = 0;

  /** Signs a user up, and returns the headers that authenticate as them. */
  async function signUp(email: string, role: Role = 'customer') {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/sign-up',
      payload: { email, password: 'correct horse battery' },
      // Each user signs up from an address of their own, as they would in
      // production: sign-up is rate-limited per IP address.
      remoteAddress: `10.0.0.${++clients}`,
    });
    await db.update(users).set({ role }).where(eq(users.email, email));
    return { authorization: `Bearer ${res.json<{ accessToken: string }>().accessToken}` };
  }

  /** A room open 08:00 to 18:00 UTC, with one-hour slots. */
  async function createRoom() {
    const res = await app.inject({
      method: 'POST',
      url: '/resources',
      headers: await signUp(`staff-${crypto.randomUUID()}@example.com`, 'staff'),
      payload: { name: 'Room', timeZone: 'UTC', opensAt: '08:00', closesAt: '18:00', slotMinutes: 60 },
    });
    expect(res.statusCode).toBe(201);
    return res.json<{ id: string }>().id;
  }

  function book(headers: Record<string, string>, resourceId: string, startsAt: string, endsAt: string) {
    return app.inject({ method: 'POST', url: '/bookings', headers, payload: { resourceId, startsAt, endsAt } });
  }

  function cancel(headers: Record<string, string>, bookingId: string) {
    return app.inject({ method: 'POST', url: `/bookings/${bookingId}/cancel`, headers });
  }

  it('lets only staff create resources', async () => {
    const payload = { name: 'Room', timeZone: 'UTC', opensAt: '08:00', closesAt: '18:00', slotMinutes: 60 };
    const customer = await signUp('customer@example.com');
    expect((await app.inject({ method: 'POST', url: '/resources', payload })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/resources', headers: customer, payload })).statusCode).toBe(403);
  });

  it('books a slot exactly once when ten users race for it', async () => {
    const roomId = await createRoom();
    const racers = await Promise.all(Array.from({ length: 10 }, (_, i) => signUp(`racer${i}@example.com`)));

    const results = await Promise.all(racers.map((headers) => book(headers, roomId, at('10:00'), at('11:00'))));

    expect(results.map((res) => res.statusCode).sort()).toEqual([201, ...Array(9).fill(409)]);
    const rows = await db.select().from(bookings).where(eq(bookings.resourceId, roomId));
    expect(rows).toHaveLength(1);
  });

  it('accepts back-to-back bookings, and refuses overlapping ones', async () => {
    const roomId = await createRoom();
    const headers = await signUp('back-to-back@example.com');

    expect((await book(headers, roomId, at('10:00'), at('11:00'))).statusCode).toBe(201);
    // Ends exactly when the next one starts: the ranges are half-open.
    expect((await book(headers, roomId, at('11:00'), at('12:00'))).statusCode).toBe(201);
    expect((await book(headers, roomId, at('09:00'), at('10:00'))).statusCode).toBe(201);
    // Any overlap, even one minute, is refused.
    expect((await book(headers, roomId, at('11:59'), at('13:00'))).statusCode).toBe(409);

    const availability = await app.inject({ method: 'GET', url: `/resources/${roomId}/availability?date=${day}` });
    const { slots } = availability.json<{ slots: { startsAt: string }[] }>();
    const starts = slots.map((slot) => slot.startsAt.slice(11, 16));
    expect(starts).toEqual(['08:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00']);
  });

  it('frees the slot when a booking is cancelled', async () => {
    const roomId = await createRoom();
    const ada = await signUp('ada@example.com');
    const bob = await signUp('bob@example.com');
    const booking = (await book(ada, roomId, at('14:00'), at('15:00'))).json<{ id: string }>();

    // Someone else's booking is a 404, as if it didn't exist.
    expect((await cancel(bob, booking.id)).statusCode).toBe(404);
    expect((await cancel(ada, booking.id)).json()).toMatchObject({ status: 'cancelled' });
    expect((await cancel(ada, booking.id)).statusCode).toBe(409);

    // The cancelled booking still overlaps, but the constraint only counts confirmed ones.
    expect((await book(bob, roomId, at('14:30'), at('15:30'))).statusCode).toBe(201);
  });

  it('refuses to cancel a booking that starts within the cutoff', async () => {
    const roomId = await createRoom();
    const headers = await signUp('late@example.com');
    const [{ id: userId }] = await db.select({ id: users.id }).from(users).where(eq(users.email, 'late@example.com'));
    // Inserted directly: it starts in an hour, whatever the room's opening hours.
    const [booking] = await db
      .insert(bookings)
      .values({
        resourceId: roomId,
        userId,
        startsAt: new Date(Date.now() + 60 * 60 * 1000),
        endsAt: new Date(Date.now() + 2 * 60 * 60 * 1000),
      })
      .returning();

    expect((await cancel(headers, booking.id)).statusCode).toBe(409);
    const [row] = await db.select().from(bookings).where(eq(bookings.id, booking.id));
    expect(row.status).toBe('confirmed');
  });
});
```

- **"books a slot exactly once"** mengirim sepuluh pemesanan untuk jam yang sama secara bersamaan, dari sepuluh pengguna. Satu mendapatkan 201 dan sembilan mendapatkan 409, dan tabel hanya menyimpan satu pemesanan.
- **"back-to-back"** memesan pukul 10:00 hingga 11:00, lalu 11:00 hingga 12:00 dan 09:00 hingga 10:00, yang bersentuhan tanpa tumpang tindih, lalu pemesanan yang tumpang tindih selama satu menit. Slot kosong yang tersisa adalah slot yang tidak diambil oleh pemesanan tersebut.
- **"frees the slot"** memeriksa bahwa klausa `WHERE` milik constraint berfungsi: begitu pemesanan dibatalkan, pemesanan yang tumpang tindih akan berhasil.
- **"within the cutoff"** menyisipkan pemesanan yang dimulai dalam satu jam langsung ke tabel, karena apakah API menerimanya bergantung pada waktu pengujian dijalankan, lalu gagal membatalkannya.

Buat database tersendiri, karena pengujian akan mengosongkan tabel-tabelnya, lalu jalankan:

```bash
$ docker exec booking-db psql -U postgres -c "CREATE DATABASE booking_test"
$ TEST_DATABASE_URL=postgres://postgres:booking@localhost:5432/booking_test npm run test:e2e -- --no-file-parallelism

 Test Files  2 passed (2)
      Tests  10 passed (10)
```

Pengujian penyimpanan refresh-token dari tutorial JWT juga dijalankan. Kedua file pengujian mengosongkan tabel dari database yang sama, sehingga `--no-file-parallelism` menjalankannya satu per satu.

Hapus constraint dari database pengujian (`ALTER TABLE bookings DROP CONSTRAINT bookings_no_overlap`) lalu jalankan pengujian lagi: kesepuluh pengguna yang berlomba mendapatkan 201, dan pemesanan yang tumpang tindih pada pengujian back-to-back juga diterima.

#### Daftar periksa produksi

Semua yang ada di [daftar periksa](/tutorials/rest-api-jwt-authentication#daftar-periksa-production) tutorial JWT berlaku. Khusus untuk pemesanan:

- **Kirimkan migrasi kustom seperti migrasi lainnya.** `drizzle-kit migrate` menjalankannya secara berurutan, sebagai langkah rilis. Pernyataan pertamanya membuat `btree_gist`; jika peran yang menjalankan migrasi tidak boleh membuat ekstensi pada database Anda, minta administrator membuatnya sekali.
- **Bersihkan tumpang tindih sebelum menambahkan constraint ke tabel yang sudah ada.** `ALTER TABLE ... ADD CONSTRAINT` akan gagal, sambil menyebutkan dua baris yang berkonflik, jika sudah ada pemesanan terkonfirmasi yang tumpang tindih.
- **Pertahankan waktu dalam UTC dari ujung ke ujung.** Simpan `timestamptz`, kembalikan ISO 8601 dengan `Z`, dan konversi ke waktu lokal hanya untuk tampilan di klien. Simpan zona waktu sebagai nama IANA, jangan pernah sebagai offset tetap seperti `+01:00`, yang salah selama setengah tahun.
- **Petakan hanya pelanggaran constraint Anda ke 409.** Setiap error database lainnya adalah kecacatan dan harus tetap menjadi 500, agar dilaporkan sebagai demikian.
- **Berikan pasangan kunci Observe tersendiri untuk produksi, dan pahami arti 409 di sana.** Buat pasangan tersebut di halaman **API Keys** proyek, dan atur sebagai `OBSERVE_APP_KEY` dan `OBSERVE_APP_SECRET` di lingkungan platform: `start:prod` tidak memuat `.env`. [NestJS Observe](/observability/error-monitoring) kemudian mencantumkan setiap request yang gagal dalam tampilan Errors-nya, tetapi exception yang sengaja dilempar oleh kode Anda, seperti `ConflictException` ini, tidak dihitung sebagai kecacatan baru, dan response 4xx tidak dihitung terhadap tingkat error. Slot sibuk yang coba dipesan banyak pengguna muncul sebagai 409, bukan sebagai peringatan. `23P01` yang tidak dipetakan, atau deadlock `40P01`, adalah 500, dan akan memicu peringatan.
- **Pantau kunci di bawah beban.** Pemesanan untuk satu resource populer saling menunggu pada barisnya, selama satu `INSERT`. Observe mencatat latensi rata-rata dan p95 dari setiap route, sehingga perlambatan `POST /bookings` saat lonjakan terlihat jelas.

#### Langkah selanjutnya

- Tahan slot selama pengguna membayar: pemesanan dengan status `held` dan `expires_at`. Klausa `WHERE` pada constraint tidak dapat membandingkan dengan `now()`, karena predikat indeks harus selalu memberikan hasil yang sama setiap saat, sehingga penahanan yang kedaluwarsa memblokir slotnya sampai sebuah pernyataan melepaskannya. Lepaskan penahanan yang kedaluwarsa dari resource yang sama di dalam pernyataan atau transaksi pemesanan itu sendiri, atau dari [scheduled job](/application/task-scheduling).
- Kirim konfirmasi dan pengingat sebelum setiap pemesanan, di luar request: [Mail](/application/mail) dan [Queues](/application/queues).
- Berikan staf tampilan untuk setiap pemesanan pada sebuah resource, dan izinkan mereka membatalkan pemesanan mana pun, dengan [policy](/security/authorization) lain.
- Lihat pemesanan yang lambat dan SQL-nya di produksi, request demi request: [Observability](/observability/overview).
