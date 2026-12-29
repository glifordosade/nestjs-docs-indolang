### Prisma

[Prisma](https://www.prisma.io) adalah ORM [open-source](https://github.com/prisma/prisma) untuk Node.js dan TypeScript. Anda dapat menggunakannya sebagai **alternatif** untuk menulis SQL biasa atau alat akses database lainnya, seperti SQL query builder (misalnya [knex.js](https://knexjs.org/)) atau ORM lain (seperti [TypeORM](https://typeorm.io/) dan [Sequelize](https://sequelize.org/)). Prisma mendukung PostgreSQL, MySQL, SQL Server, SQLite, CockroachDB, dan MongoDB (lihat [database yang didukung](https://www.prisma.io/docs/orm/reference/supported-databases)). Bab ini menggunakan Prisma ORM 7, yang bekerja dengan database SQL; proyek MongoDB untuk saat ini tetap menggunakan Prisma ORM 6.

Meskipun Anda dapat menggunakan Prisma dengan JavaScript biasa, Prisma dirancang untuk TypeScript dan memberikan tingkat keamanan tipe yang melampaui jaminan ORM lain di ekosistem TypeScript. Lihat [perbandingan jaminan keamanan tipe Prisma dan TypeORM](https://www.prisma.io/docs/orm/more/comparisons/prisma-and-typeorm#type-safety) untuk detail selengkapnya.

Prisma tidak memiliki package khusus Nest. Sebagai gantinya, Anda menghasilkan client yang type-safe (Prisma Client) dari schema Prisma Anda, membungkusnya dalam sebuah provider, dan menyuntikkan provider tersebut di mana pun Anda memerlukan akses database. Bab ini menyiapkan integrasi tersebut dengan database [SQLite](https://sqlite.org/), yang tidak memerlukan server database, serta mencatat perbedaan untuk PostgreSQL, MySQL, dan SQL Server di sepanjang pembahasan.

> info **Catatan** Untuk ringkasan cara kerja Prisma, ikuti [Mulai Cepat](https://www.prisma.io/docs/getting-started/prisma-orm/quickstart/prisma-postgres) atau baca [Pengantar](https://www.prisma.io/docs/orm/overview/introduction/what-is-prisma) di [dokumentasi Prisma](https://www.prisma.io/docs). Untuk menambahkan Prisma ke proyek yang sudah memiliki database, ikuti panduan [menambahkan Prisma ke proyek yang sudah ada](https://www.prisma.io/docs/getting-started/setup-prisma/add-to-existing-project-typescript-postgres). Jika Anda bermigrasi dari TypeORM, baca [Bermigrasi dari TypeORM ke Prisma](https://www.prisma.io/docs/guides/migrate-from-typeorm).

#### Instalasi

Pasang [Prisma CLI](https://www.prisma.io/docs/orm/tools/prisma-cli) dan `dotenv` sebagai dependensi pengembangan, lalu pasang Prisma Client serta driver adapter untuk database Anda. Untuk SQLite, adapter `@prisma/adapter-better-sqlite3` juga memasang driver `better-sqlite3`:

```bash
$ npm install prisma@7 dotenv --save-dev
$ npm install @prisma/client@7 @prisma/adapter-better-sqlite3
```

> warning **Peringatan** Pasang Prisma ORM 7 secara eksplisit, seperti yang ditunjukkan di atas. Pada saat penulisan ini, tag `latest` dari package `prisma` di npm mengarah ke pra-rilis Prisma 8, yang merupakan CLI berbeda dan tidak menyediakan perintah `prisma migrate` maupun `prisma generate` yang digunakan dalam bab ini. Pastikan `prisma` dan `@prisma/client` berada pada versi mayor yang sama.

<details><summary>Perluas jika Anda menggunakan PostgreSQL, MySQL, SQL Server, atau Azure SQL</summary>

Pasang adapter untuk database Anda sebagai pengganti `@prisma/adapter-better-sqlite3`. Setiap package adapter sudah menyertakan driver databasenya.

- Untuk PostgreSQL:

```bash
$ npm install @prisma/adapter-pg
```

- Untuk MySQL (dan MariaDB):

```bash
$ npm install @prisma/adapter-mariadb
```

- Untuk SQL Server dan Azure SQL:

```bash
$ npm install @prisma/adapter-mssql
```

</details>

Selanjutnya, buat pengaturan awal Prisma dengan perintah `init`. Awali perintah Prisma CLI dengan `npx` agar menjalankan versi yang terpasang di proyek Anda:

```bash
$ npx prisma init --datasource-provider sqlite --output ../src/generated/prisma
```

Perintah ini membuat berkas-berkas berikut:

- `prisma/schema.prisma`: Berisi schema database Anda, termasuk provider sumber data dan generator Prisma Client
- `prisma7.config.ts`: Berkas konfigurasi Prisma, dibuat di root proyek. Berkas ini menetapkan lokasi schema dan migrasi, serta membaca URL koneksi database dari variabel lingkungan `DATABASE_URL`. Rilis Prisma ORM sebelum 7.10 menamai berkas ini `prisma.config.ts`, yang masih dikenali oleh Prisma.
- `.env`: Berkas [dotenv](https://github.com/motdotla/dotenv) yang menyimpan URL koneksi database dalam variabel lingkungan `DATABASE_URL`

Perintah ini juga menambahkan `.env` dan direktori client yang dihasilkan ke berkas `.gitignore` Anda.

#### Menetapkan jalur output generator

Prisma Client dihasilkan ke dalam direktori yang ditetapkan oleh field `output` pada blok `generator`, relatif terhadap berkas schema. Opsi `--output` di atas menempatkan client di dalam `src`, sehingga ikut dikompilasi bersama seluruh aplikasi Anda. Tanpa opsi tersebut, `prisma init` menetapkan jalurnya ke `../generated/prisma`, yang berada di luar `src`. Anda juga dapat menetapkan jalur tersebut secara langsung di schema Prisma Anda:

```groovy
generator client {
  provider = "prisma-client"
  output   = "../src/generated/prisma"
}
```

Karena client yang dihasilkan dikecualikan dari kontrol versi, jalankan `npx prisma generate` sebelum Anda melakukan build aplikasi pada checkout baru atau di CI.

#### Mengonfigurasi format module

Prisma menyimpulkan format module dari client yang dihasilkan melalui berkas `tsconfig.json` Anda. Proyek NestJS yang menggunakan ES module (default untuk proyek baru) mendapatkan client ES module, sehingga tidak memerlukan konfigurasi tambahan.

Jika proyek Anda menggunakan CommonJS, atur `moduleFormat` di generator menjadi `cjs`:

```groovy
generator client {
  provider     = "prisma-client"
  output       = "../src/generated/prisma"
  moduleFormat = "cjs"
}
```

> info **Catatan** Client ESM yang dihasilkan bergantung pada `import.meta`, yang tidak tersedia di CommonJS. Rilis sebelum Prisma ORM 7.10 menghasilkan ES module setiap kali `tsconfig.json` mengatur `module` ke `nodenext`, bahkan dalam proyek CommonJS, jadi atur `moduleFormat` secara eksplisit alih-alih mengandalkan inferensi tersebut.

#### Menetapkan koneksi database

Blok `datasource` dalam berkas `schema.prisma` Anda menentukan database yang Anda gunakan. Dengan opsi `--datasource-provider sqlite`, `prisma init` mengatur field `provider`-nya menjadi `sqlite` (defaultnya adalah `postgresql`):

```groovy
datasource db {
  provider = "sqlite"
}
```

URL koneksi itu sendiri bukan bagian dari schema: berkas konfigurasi Prisma membacanya dari variabel lingkungan `DATABASE_URL`, yang diatur oleh `prisma init` di `.env`:

```bash
DATABASE_URL="file:./dev.db"
```

Database SQLite adalah sebuah berkas biasa, jadi alih-alih _host_ dan _port_, URL koneksi menunjuk ke berkas lokal, dalam hal ini `dev.db` di root proyek. Prisma membuat berkas tersebut saat Anda menjalankan migrasi pertama.

Prisma CLI memuat `.env` melalui impor `dotenv/config` di bagian atas berkas konfigurasi Prisma. Namun, aplikasi NestJS Anda tidak memuat `.env` secara otomatis. Pasang package `@nestjs/config` dan daftarkan [`ConfigModule`](/application/configuration) secara global di `AppModule` Anda, agar `PrismaService` dapat membaca `DATABASE_URL` melalui `ConfigService`:

```bash
$ npm install @nestjs/config
```

```typescript
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true })],
})
export class AppModule {}
```

<details><summary>Perluas jika Anda menggunakan PostgreSQL, MySQL, SQL Server, atau Azure SQL</summary>

Dengan PostgreSQL, MySQL, dan SQL Server, URL koneksi menunjuk ke _server database_. Teruskan provider yang sesuai ke `prisma init` (mis., `--datasource-provider postgresql`), atau ubah field `provider` pada blok `datasource`, lalu atur `DATABASE_URL` di `.env`. Lihat [referensi URL koneksi](https://www.prisma.io/docs/orm/reference/connection-urls) untuk format yang diperlukan.

**PostgreSQL**

```groovy
datasource db {
  provider = "postgresql"
}
```

```bash
DATABASE_URL="postgresql://USER:PASSWORD@HOST:PORT/DATABASE?schema=SCHEMA"
```

Ganti placeholder huruf besar dengan kredensial database Anda. Jika Anda tidak yakin apa yang harus diisi untuk placeholder `SCHEMA`, kemungkinan besar nilainya adalah default `public`. Jika Anda belum memiliki server PostgreSQL, jalankan `npx prisma dev` untuk memulai database Prisma Postgres lokal di terminal Anda.

**MySQL**

```groovy
datasource db {
  provider = "mysql"
}
```

```bash
DATABASE_URL="mysql://USER:PASSWORD@HOST:PORT/DATABASE"
```

Ganti placeholder huruf besar dengan kredensial database Anda.

**Microsoft SQL Server / Azure SQL Server**

```groovy
datasource db {
  provider = "sqlserver"
}
```

```bash
DATABASE_URL="sqlserver://HOST:PORT;database=DATABASE;user=USER;password=PASSWORD;encrypt=true"
```

Ganti placeholder huruf besar dengan kredensial database Anda. Jika Anda tidak yakin apa yang harus diisi untuk opsi `encrypt`, kemungkinan besar nilainya adalah default `true`.

</details>

#### Model dan migrasi

[Prisma Migrate](https://www.prisma.io/docs/orm/prisma-migrate/getting-started) menghasilkan file migrasi SQL dari model data deklaratif pada schema Prisma Anda. File migrasi ini sepenuhnya dapat disesuaikan, sehingga Anda dapat mengonfigurasi fitur tambahan dari database yang mendasarinya atau menyertakan perintah tambahan (misalnya, untuk seeding).

Bab ini menggunakan dua model. Tambahkan keduanya ke file `schema.prisma` Anda:

```groovy
model User {
  id    Int     @default(autoincrement()) @id
  email String  @unique
  name  String?
  posts Post[]
}

model Post {
  id        Int      @default(autoincrement()) @id
  title     String
  content   String?
  published Boolean? @default(false)
  author    User?    @relation(fields: [authorId], references: [id])
  authorId  Int?
}
```

Kemudian buat migrasi pertama dan jalankan pada database:

```bash
$ npx prisma migrate dev --name init
```

Perintah `prisma migrate dev` menghasilkan file SQL dan menjalankannya secara langsung pada database. Karena database belum ada, perintah ini juga membuat file `dev.db`. File migrasi dibuat di dalam direktori `prisma`:

```bash
$ tree prisma
prisma
├── migrations
│   ├── 20201207100915_init
│   │   └── migration.sql
│   └── migration_lock.toml
└── schema.prisma
```

<details><summary>Perluas untuk melihat pernyataan SQL yang dihasilkan</summary>

Tabel berikut telah dibuat di dalam database SQLite Anda:

```sql
-- CreateTable
CREATE TABLE "User" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "email" TEXT NOT NULL,
    "name" TEXT
);

-- CreateTable
CREATE TABLE "Post" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "title" TEXT NOT NULL,
    "content" TEXT,
    "published" BOOLEAN DEFAULT false,
    "authorId" INTEGER,
    CONSTRAINT "Post_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");
```

</details>

#### Menghasilkan Prisma Client

Prisma Client adalah client database yang type-safe yang _dihasilkan_ dari schema Prisma Anda. Pendekatan ini memungkinkan Prisma Client mengekspos operasi [CRUD](https://www.prisma.io/docs/orm/prisma-client/queries/crud) yang _disesuaikan_ secara khusus dengan model Anda. Hasilkan client beserta tipenya dengan perintah `generate`:

```bash
$ npx prisma generate
```

`prisma migrate dev` tidak menjalankan perintah ini untuk Anda. Setiap kali Anda mengubah schema, jalankan ulang `prisma generate` agar client dan tipenya tetap sinkron.

File `client.ts` yang dihasilkan adalah titik masuk (entry point) dari client. File ini mengekspor class `PrismaClient`, tipe untuk setiap model (misalnya, `User` dan `Post`), serta namespace `Prisma` yang berisi tipe input untuk query (misalnya, `Prisma.UserCreateInput`). Seperti impor relatif lainnya pada proyek ESM, impor file tersebut dengan ekstensi `.js` (`./generated/prisma/client.js`).

#### PrismaService

Dalam aplikasi NestJS, Anda mengekspos Prisma Client melalui sebuah provider. Buat class `PrismaService` yang mewarisi (extends) `PrismaClient`, sehingga service tersebut memiliki seluruh API Prisma Client, lalu teruskan driver adapter untuk database Anda ke constructor `PrismaClient`. Prisma ORM 7 memerlukan driver adapter (atau URL Prisma Accelerate) untuk membuat client.

Buat file `prisma.service.ts` di dalam direktori `src/prisma`:

```typescript
import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import { PrismaClient } from '../generated/prisma/client.js';

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  constructor(configService: ConfigService) {
    const adapter = new PrismaBetterSqlite3({
      url: configService.getOrThrow<string>('DATABASE_URL'),
    });
    super({ adapter });
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
```

Constructor membaca `DATABASE_URL` melalui `ConfigService` sebelum memanggil `super()`. Method `getOrThrow()` akan melempar error jika variabel tersebut belum diatur, sehingga URL koneksi yang hilang akan menghentikan aplikasi saat startup. Hook `onModuleInit()` dan `onModuleDestroy()` mengelola koneksi, seperti yang dijelaskan dalam [Lifecycle koneksi](#lifecycle-koneksi).

> info **Petunjuk** Jika Anda tidak menggunakan `@nestjs/config`, jalankan Node.js dengan flag `--env-file=.env` dan baca `process.env.DATABASE_URL` di dalam constructor sebagai gantinya.

<details><summary>Perluas jika Anda menggunakan PostgreSQL, MySQL, SQL Server, atau Azure SQL</summary>

Ganti `PrismaBetterSqlite3` dengan class adapter untuk database Anda (`PrismaPg`, `PrismaMariaDb`, atau `PrismaMssql`), lalu teruskan pengaturan koneksi yang diharapkan oleh drivernya. Masing-masing adapter ini juga menerima connection string. Sebagai contoh, dengan PostgreSQL:

```typescript
import { PrismaPg } from '@prisma/adapter-pg';

// inside the PrismaService constructor
const adapter = new PrismaPg({
  connectionString: configService.getOrThrow<string>('DATABASE_URL'),
});
super({ adapter });
```

</details>

#### Lifecycle koneksi

Prisma Client terhubung secara lazy, yaitu saat mengirim query pertama. Memanggil `$connect()` pada hook `onModuleInit()` akan membuat koneksi saat bootstrap aplikasi, sehingga koneksi yang salah dikonfigurasi akan gagal saat startup, bukan pada request pertama.

Memanggil `$disconnect()` pada hook `onModuleDestroy()` akan menutup koneksi saat aplikasi dimatikan. Ini juga membuang (dispose) driver adapter, yang menutup koneksi driver yang mendasarinya (misalnya, mengakhiri connection pool yang dibuat oleh `PrismaPg`). Nest memanggil `onModuleDestroy()` saat Anda memanggil `app.close()`. Agar hook ini juga dipanggil ketika proses menerima sinyal terminasi seperti `SIGTERM`, aktifkan shutdown hook di file `main.ts` Anda:

```typescript
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks();
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
```

Lihat [Application shutdown](/fundamentals/lifecycle-events#penutupan-aplikasi) untuk mempelajari lebih lanjut mengenai shutdown hook.

> info **Petunjuk** Prisma ORM 7 tidak mendukung event `beforeExit` (`$on('beforeExit', ...)`) yang digunakan oleh integrasi Prisma versi lama untuk menutup aplikasi. Gunakan lifecycle hook Nest yang ditunjukkan di atas sebagai gantinya.

#### PrismaModule

Daftarkan `PrismaService` di dalam module khusus yang mengekspornya. Buat file `prisma.module.ts` di sebelah file service tersebut:

```typescript
import { Module } from '@nestjs/common';
import { PrismaService } from './prisma.service.js';

@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class PrismaModule {}
```

Impor `PrismaModule` ke setiap module yang membutuhkan akses database. Provider bersifat singleton secara default, sehingga semua module yang mengimpornya berbagi instance `PrismaService` dan koneksi yang sama.

> info **Petunjuk** Jika sebagian besar module Anda membutuhkan akses database, Anda dapat menambahkan decorator `@Global()` pada `PrismaModule` dan mengimpornya cukup sekali di root module Anda. Lihat [Global modules](/modules#global-module) untuk pertimbangannya.

#### Melakukan query dari service

Dengan `PrismaModule` yang sudah siap, inject `PrismaService` ke dalam provider Anda dan lakukan query ke database melalui property modelnya, seperti `this.prisma.user`. `UsersService` berikut membungkus query CRUD untuk model `User`:

```typescript
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { Prisma, User } from '../generated/prisma/client.js';

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async user(where: Prisma.UserWhereUniqueInput): Promise<User | null> {
    return this.prisma.user.findUnique({ where });
  }

  async users(params: {
    skip?: number;
    take?: number;
    cursor?: Prisma.UserWhereUniqueInput;
    where?: Prisma.UserWhereInput;
    orderBy?: Prisma.UserOrderByWithRelationInput;
  }): Promise<User[]> {
    const { skip, take, cursor, where, orderBy } = params;
    return this.prisma.user.findMany({ skip, take, cursor, where, orderBy });
  }

  async createUser(data: Prisma.UserCreateInput): Promise<User> {
    return this.prisma.user.create({ data });
  }

  async updateUser(params: {
    where: Prisma.UserWhereUniqueInput;
    data: Prisma.UserUpdateInput;
  }): Promise<User> {
    const { where, data } = params;
    return this.prisma.user.update({ data, where });
  }

  async deleteUser(where: Prisma.UserWhereUniqueInput): Promise<User> {
    return this.prisma.user.delete({ where });
  }
}
```

Service tersebut menggunakan tipe yang dihasilkan untuk parameter dan nilai kembaliannya, sehingga Anda tidak perlu menulis interface terpisah untuk model Anda. Pada aplikasi dunia nyata, service juga merupakan tempat bagi logika bisnis Anda. Sebagai contoh, `UsersService` dapat memiliki method `updatePassword()` yang bertanggung jawab untuk memperbarui kata sandi pengguna.

Controller kemudian mengekspos service tersebut melalui route handler:

```typescript
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
} from '@nestjs/common';
import { UsersService } from './users.service.js';
import { User as UserModel } from '../generated/prisma/client.js';

@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  async findAll(@Query('search') search?: string): Promise<UserModel[]> {
    return this.usersService.users({
      where: search
        ? {
            OR: [
              { name: { contains: search } },
              { email: { contains: search } },
            ],
          }
        : undefined,
      orderBy: { id: 'asc' },
    });
  }

  @Get(':id')
  async findOne(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<UserModel | null> {
    return this.usersService.user({ id });
  }

  @Post()
  async create(
    @Body() userData: { name?: string; email: string },
  ): Promise<UserModel> {
    return this.usersService.createUser(userData);
  }

  @Delete(':id')
  async remove(@Param('id', ParseIntPipe) id: number): Promise<UserModel> {
    return this.usersService.deleteUser({ id });
  }
}
```

> info **Petunjuk** Tipe yang dihasilkan hanya ada pada waktu kompilasi (compile time), sehingga `ValidationPipe` tidak dapat menggunakannya untuk memvalidasi payload request. Untuk memvalidasi body request, deklarasikan sebuah class DTO, seperti yang dijelaskan dalam [Validasi](/application/validation).

Terakhir, daftarkan controller dan service tersebut di dalam `UsersModule` yang mengimpor `PrismaModule`, lalu impor `UsersModule` ke dalam `AppModule` Anda:

```typescript
import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import { UsersController } from './users.controller.js';
import { UsersService } from './users.service.js';

@Module({
  imports: [PrismaModule],
  controllers: [UsersController],
  providers: [UsersService],
})
export class UsersModule {}
```

#### Transaksi

Prisma Client menawarkan beberapa cara untuk menjalankan query di dalam transaksi (lihat [Transactions and batch queries](https://www.prisma.io/docs/orm/prisma-client/queries/transactions)):

- **Nested writes**, yang membuat atau memperbarui record beserta record terkait dalam satu query, berjalan secara otomatis di dalam transaksi.
- **Operasi sekuensial**: teruskan array berisi query ke `$transaction()`. Prisma menjalankannya secara berurutan dalam satu transaksi, dan mengembalikan array berisi hasilnya.
- **Transaksi interaktif**: teruskan fungsi async ke `$transaction()`. Prisma akan melakukan commit transaksi saat fungsi tersebut selesai (resolve) dan melakukan rollback saat fungsi tersebut melempar error (throw).

Method berikut menunjukkan dua bentuk terakhir tersebut di dalam `UsersService`:

```typescript
async publishedPosts(skip: number, take: number) {
  const [posts, total] = await this.prisma.$transaction([
    this.prisma.post.findMany({ where: { published: true }, skip, take }),
    this.prisma.post.count({ where: { published: true } }),
  ]);
  return { posts, total };
}

async deleteUserWithPosts(id: number): Promise<User> {
  return this.prisma.$transaction(async (tx) => {
    await tx.post.deleteMany({ where: { authorId: id } });
    return tx.user.delete({ where: { id } });
  });
}
```

Di dalam transaksi interaktif, kirim setiap query melalui transaction client (`tx`) yang diteruskan Prisma ke fungsi tersebut. Query yang dikirim melalui `this.prisma` berjalan di luar transaksi. Kedua bentuk `$transaction()` menerima objek opsi sebagai argumen kedua, dengan property `maxWait`, `timeout`, dan `isolationLevel`.

Meneruskan `tx` melalui setiap method yang terlibat dalam transaksi akan membuat service Anda saling terikat satu sama lain. Untuk mendeklarasikan batas transaksi menggunakan decorator sebagai gantinya, gunakan plugin transactional dari package [`nestjs-cls`](/recipes/async-local-storage#nestjs-cls) dengan [Prisma adapter](https://papooch.github.io/nestjs-cls/plugins/available-plugins/transactional/prisma-adapter) miliknya (`@nestjs-cls/transactional-adapter-prisma`). Plugin ini menyimpan transaction client yang aktif di dalam async local storage dan menyediakan decorator `@Transactional()` serta `TransactionHost` yang dapat di-inject.

#### Pengujian

Saat Anda melakukan unit test pada provider yang bergantung pada `PrismaService`, Anda biasanya ingin menghindari koneksi database. Karena `PrismaService` adalah class provider biasa, Anda dapat menggantinya dengan mock menggunakan class itu sendiri sebagai injection token dan salah satu teknik [custom provider](/fundamentals/custom-providers) standar, seperti `useValue`:

```typescript
import { Test } from '@nestjs/testing';
import { vi } from 'vitest';
import { PrismaService } from '../prisma/prisma.service.js';
import { UsersService } from './users.service.js';

describe('UsersService', () => {
  let usersService: UsersService;
  const prismaMock = {
    user: {
      findUnique: vi.fn(),
    },
  };

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: PrismaService, useValue: prismaMock },
      ],
    }).compile();

    usersService = moduleRef.get(UsersService);
  });

  it('returns a user by id', async () => {
    const user = { id: 1, email: 'alice@prisma.io', name: 'Alice' };
    prismaMock.user.findUnique.mockResolvedValue(user);

    expect(await usersService.user({ id: 1 })).toEqual(user);
    expect(prismaMock.user.findUnique).toHaveBeenCalledWith({
      where: { id: 1 },
    });
  });
});
```

Mock tersebut menggantikan `PrismaService` sepenuhnya, sehingga hook `onModuleInit()` tidak berjalan dan pengujian tidak pernah membuka koneksi database. Saat Anda menguji module yang mengimpor `PrismaModule`, ganti provider tersebut dengan `overrideProvider(PrismaService)` sebagai gantinya. Lihat [Testing](/fundamentals/testing) untuk utilitas pengujian lainnya.

#### Observabilitas

[NestJS Observe](https://www.observe.nestjs.com/?ref=docs-prisma 'NestJS Observe'), platform observabilitas resmi kami, merekam query Prisma melalui driver adapter tempat query tersebut dijalankan. Pada PostgreSQL (`@prisma/adapter-pg`) dan SQL Server (`@prisma/adapter-mssql`), setiap pernyataan menjadi sebuah span di bawah method provider yang menjalankannya, dengan nilainya yang telah dihapus, sehingga request yang lambat menunjukkan query mana yang sedang ditunggu dan loop N+1 terlihat sebagai satu pernyataan yang berulang. Adapter MySQL dan MariaDB (`@prisma/adapter-mariadb`) serta adapter SQLite berjalan pada driver yang belum diinstrumentasi. Lihat [Database queries and outbound HTTP](/observability/sdk#query-basis-data-dan-http-keluar).

<figure><img src="https://www.observe.nestjs.com/docs/telemetry/sql.webp" alt="A query opened in the waterfall" /></figure>

#### Contoh

Contoh proyek yang siap dijalankan untuk [REST](https://github.com/prisma/prisma-examples/tree/b53fad046a6d55f0090ddce9fd17ec3f9b95cab3/orm/nest) dan [GraphQL](https://github.com/prisma/prisma-examples/tree/b53fad046a6d55f0090ddce9fd17ec3f9b95cab3/orm/nest-graphql) tersedia di repository [`prisma-examples`](https://github.com/prisma/prisma-examples/). Untuk sumber daya lainnya, lihat [NestJS & Prisma](https://www.prisma.io/nestjs) di situs web Prisma.
