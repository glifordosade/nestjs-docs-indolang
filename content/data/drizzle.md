### Drizzle

Sebagai alternatif untuk TypeORM, Anda dapat menggunakan [Drizzle ORM](https://orm.drizzle.team/) dengan package `@nestjs/drizzle`. Drizzle adalah ORM yang ringan dan mengutamakan TypeScript. Anda mendeklarasikan tabel dengan fungsi biasa dan menulis query dengan query builder bergaya SQL (atau API relational query untuk pembacaan bersarang), dan Drizzle menyimpulkan setiap tipe hasil dari schema. Tidak ada entity class, decorator, atau langkah pembuatan kode.

Untuk memulai, instal dependensi yang diperlukan. Bab ini menggunakan [PostgreSQL](https://www.postgresql.org/) dengan driver `node-postgres`, tetapi Drizzle mendukung banyak database lain, termasuk MySQL, SQLite, dan Microsoft SQL Server, serta database serverless seperti Neon, Turso, dan Cloudflare D1. Langkah-langkah dalam bab ini sama untuk setiap database yang didukung Drizzle: instal driver untuk database Anda, dan impor `drizzle()` dari [entry point](https://orm.drizzle.team/docs/connect-overview) yang sesuai (misalnya, `drizzle-orm/mysql2` atau `drizzle-orm/libsql`) sebagai pengganti `drizzle-orm/node-postgres`.

```bash
$ npm install --save @nestjs/drizzle drizzle-orm@rc pg
$ npm install --save-dev drizzle-kit@rc @types/pg
```

> info **Petunjuk** Bab ini menggunakan Drizzle ORM v1, yang saat ini dipublikasikan di bawah tag `rc`. Dokumentasi Drizzle ditulis untuk versi ini. `@nestjs/drizzle` juga mendukung Drizzle v0.35 ke atas. Pada v0.x, hanya relasi dan relational query yang bekerja berbeda dari bab ini (lihat [Upgrading to v1](https://orm.drizzle.team/docs/upgrade-v1)).

#### Schema

Dengan Drizzle, Anda menulis schema database dalam TypeScript. Anda mendeklarasikan setiap tabel dengan fungsi seperti `pgTable()` dan mengekspornya dari file schema. Mari definisikan tabel `users`:

```typescript
@@filename(db/schema)
import { boolean, integer, pgTable, text } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  firstName: text('first_name').notNull(),
  lastName: text('last_name').notNull(),
  isActive: boolean('is_active').notNull().default(true),
});

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
```

Helper `$inferSelect` dan `$inferInsert` menurunkan tipe baris dari definisi tabel, sehingga tidak ada class model terpisah yang perlu dijaga sinkron dengan schema. Untuk tipe kolom yang tersedia, lihat [Deklarasi schema](https://orm.drizzle.team/docs/sql-schema-declaration) dalam dokumentasi Drizzle.

#### Mendaftarkan database

Setelah dependensi terinstal dan schema didefinisikan, impor `DrizzleModule` ke dalam root `AppModule`:

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { DrizzleModule } from '@nestjs/drizzle';
import { drizzle } from 'drizzle-orm/node-postgres';

@Module({
  imports: [
    DrizzleModule.forRoot({
      drizzle,
      connection: process.env.DATABASE_URL!,
    }),
  ],
})
export class AppModule {}
```

Opsi `drizzle` menerima fungsi `drizzle()` dari driver Anda. `DrizzleModule` memanggilnya dengan `connection` dan opsi Drizzle lainnya satu kali untuk setiap instance aplikasi. Oleh karena itu, setiap aplikasi, termasuk setiap aplikasi yang dibuat oleh pengujian e2e Anda, mendapatkan connection pool sendiri yang akan ditutup saat aplikasi tersebut dimatikan. Karena Anda meneruskan fungsinya, setiap driver yang didukung Drizzle bekerja dengan cara yang sama, dan TypeScript memeriksa `connection` serta opsi lainnya terhadap signature `drizzle()` dari driver tersebut.

Method `forRoot()` mendukung opsi-opsi berikut:

<table>
  <tr>
    <td><code>drizzle</code></td>
    <td>Fungsi <code>drizzle()</code> dari driver Anda, misalnya yang diekspor oleh <code>drizzle-orm/node-postgres</code></td>
  </tr>
  <tr>
    <td><code>connection</code></td>
    <td>String koneksi, atau opsi koneksi driver (misalnya, konfigurasi pool <code>pg</code>)</td>
  </tr>
  <tr>
    <td><code>db</code></td>
    <td>Instance database yang Anda buat sendiri, digunakan sebagai pengganti <code>drizzle</code> dan <code>connection</code> (lihat di bawah)</td>
  </tr>
  <tr>
    <td><code>autoCloseConnection</code></td>
    <td>Jika <code>true</code>, client database (<code>db.$client</code>) akan ditutup saat aplikasi dimatikan (default: <code>true</code>)</td>
  </tr>
</table>

Opsi lain, seperti `relations`, `logger`, atau `casing`, juga diteruskan ke `drizzle()`.

> info **Petunjuk** Seperti opsi pada module mana pun, opsi `forRoot()` dievaluasi saat file `AppModule` diimpor, sehingga `process.env.DATABASE_URL` harus sudah diatur pada saat itu (misalnya, dengan menjalankan Node.js menggunakan flag `--env-file=.env`). Untuk membaca string koneksi melalui `ConfigService`, gunakan `forRootAsync()` yang dijelaskan pada bagian "Konfigurasi async" di bawah.

> info **Petunjuk** Client ditutup saat Anda memanggil `app.close()`, atau saat proses menerima sinyal terminasi jika [shutdown hook](/fundamentals/lifecycle-events#penutupan-aplikasi) diaktifkan. Client berbasis pool (misalnya, `node-postgres`, `postgres.js`, `mysql2`) ditutup dengan `end()`, dan lainnya (misalnya, `better-sqlite3`, `libsql`, PGlite) dengan `close()`. Untuk database yang dibuat dengan fungsi [`withReplicas()`](https://orm.drizzle.team/docs/read-replicas) dari Drizzle, client dari database primary dan semua replika akan ditutup (pada Drizzle v0.44.6 ke atas; versi sebelumnya tidak mengekspos replika, sehingga hanya client primary yang ditutup). Client yang didaftarkan dengan beberapa nama hanya ditutup satu kali.

Setelah module terdaftar, Anda dapat menyuntikkan database di mana saja dalam proyek (tanpa mengimpor module apa pun) dengan decorator `@InjectDrizzle()`. Misalnya:

```typescript
@@filename(app.service)
import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

@Injectable()
export class AppService {
  constructor(
    @InjectDrizzle()
    private readonly db: NodePgDatabase,
  ) {}
}
@@switch
import { Injectable, Dependencies } from '@nestjs/common';
import { getDrizzleToken } from '@nestjs/drizzle';

@Injectable()
@Dependencies(getDrizzleToken())
export class AppService {
  constructor(db) {
    this.db = db;
  }
}
```

Untuk mendaftarkan database yang Anda buat sendiri, misalnya yang mengarahkan pembacaan ke replika dengan fungsi `withReplicas()` dari Drizzle, teruskan sebagai `db`. Buat di dalam factory `forRootAsync()`, yang dijalankan satu kali untuk setiap aplikasi:

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { DrizzleModule } from '@nestjs/drizzle';
import { drizzle } from 'drizzle-orm/node-postgres';
import { withReplicas } from 'drizzle-orm/pg-core';

@Module({
  imports: [
    DrizzleModule.forRootAsync({
      useFactory: () => ({
        db: withReplicas(drizzle(process.env.DATABASE_URL!), [
          drizzle(process.env.REPLICA_DATABASE_URL!),
        ]),
      }),
    }),
  ],
})
export class AppModule {}
```

> warning **Peringatan** Anda juga dapat meneruskan instance `db` ke `forRoot()`, misalnya yang diekspor oleh file `db` yang juga diimpor oleh skrip seed Anda. Instance semacam itu dibuat satu kali saat filenya pertama kali diimpor. Setiap aplikasi yang dibuat dari `AppModule` membagikannya, dan aplikasi pertama yang dimatikan akan menutupnya, sehingga merusak rangkaian pengujian e2e yang membuat aplikasi baru untuk setiap pengujian. Dalam kasus tersebut, atur `autoCloseConnection` ke `false` dan tutup client secara manual.

#### Queries

Berbeda dengan integrasi TypeORM, Drizzle tidak memiliki langkah `forFeature()`. Tabel Drizzle adalah objek biasa yang Anda impor di mana pun Anda membangun query, dan database terdaftar secara global sehingga provider mana pun dapat menyuntikkannya. Mari implementasikan `UsersService`:

```typescript
@@filename(users.service)
import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { users, type NewUser, type User } from '../db/schema.js';

@Injectable()
export class UsersService {
  constructor(
    @InjectDrizzle()
    private readonly db: NodePgDatabase,
  ) {}

  findAll(): Promise<User[]> {
    return this.db.select().from(users);
  }

  async findOne(id: number): Promise<User | undefined> {
    const [user] = await this.db.select().from(users).where(eq(users.id, id));
    return user;
  }

  async create(user: NewUser): Promise<User> {
    const [createdUser] = await this.db.insert(users).values(user).returning();
    return createdUser;
  }

  async remove(id: number): Promise<void> {
    await this.db.delete(users).where(eq(users.id, id));
  }
}
@@switch
import { Injectable, Dependencies } from '@nestjs/common';
import { getDrizzleToken } from '@nestjs/drizzle';
import { eq } from 'drizzle-orm';
import { users } from '../db/schema.js';

@Injectable()
@Dependencies(getDrizzleToken())
export class UsersService {
  constructor(db) {
    this.db = db;
  }

  findAll() {
    return this.db.select().from(users);
  }

  async findOne(id) {
    const [user] = await this.db.select().from(users).where(eq(users.id, id));
    return user;
  }

  async create(user) {
    const [createdUser] = await this.db.insert(users).values(user).returning();
    return createdUser;
  }

  async remove(id) {
    await this.db.delete(users).where(eq(users.id, id));
  }
}
```

Query Drizzle dijalankan saat di-await (atau dikembalikan dari fungsi `async`), dan tipe hasilnya disimpulkan dari kolom yang dipilih. Dokumentasi Drizzle membahas [selecting](https://orm.drizzle.team/docs/select), [inserting](https://orm.drizzle.team/docs/insert), [updating](https://orm.drizzle.team/docs/update), dan [deleting](https://orm.drizzle.team/docs/delete) baris secara detail.

#### Relasi

Relasi adalah asosiasi antara dua atau lebih tabel, berdasarkan field yang sama, biasanya primary key dan foreign key. [Relational query](https://orm.drizzle.team/docs/rqb-v2) Drizzle menggunakannya untuk mengambil data bersarang, seperti pengguna beserta foto-fotonya, tanpa menulis join secara manual.

Mari tambahkan tabel `photos` yang kolom `userId`-nya merujuk ke tabel `users`:

```typescript
@@filename(db/schema)
export const photos = pgTable('photos', {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  url: text().notNull(),
  userId: integer('user_id')
    .notNull()
    .references(() => users.id),
});
```

Anda mendeklarasikan relasi untuk seluruh schema sekaligus dengan fungsi `defineRelations()`. Misalnya, setiap pengguna dapat memiliki banyak foto, dan setiap foto dimiliki oleh satu pengguna:

```typescript
@@filename(db/relations)
import { defineRelations } from 'drizzle-orm';
import * as schema from './schema.js';

export const relations = defineRelations(schema, (r) => ({
  users: {
    photos: r.many.photos(),
  },
  photos: {
    user: r.one.users({
      from: r.photos.userId,
      to: r.users.id,
    }),
  },
}));
```

Agar relasi tersedia untuk relational query, teruskan ke `drizzle()` dengan opsi `relations`:

```typescript
DrizzleModule.forRoot({
  drizzle,
  connection: process.env.DATABASE_URL!,
  relations,
}),
```

Tipe database sekarang bergantung pada relasi tersebut, jadi deklarasikan satu kali dan gunakan kembali di mana pun Anda menyuntikkan database:

```typescript
@@filename(db/database)
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { relations } from './relations.js';

export type Database = NodePgDatabase<typeof relations>;
```

Dengan demikian, API `db.query` memiliki tipe yang lengkap:

```typescript
@@filename(users.service)
@Injectable()
export class UsersService {
  constructor(
    @InjectDrizzle()
    private readonly db: Database,
  ) {}

  findOneWithPhotos(id: number) {
    return this.db.query.users.findFirst({
      where: { id },
      with: { photos: true },
    });
  }
}
```

> info **Petunjuk** Relasi hanya menggerakkan relational query. Batasan foreign key berasal dari `references()` pada definisi tabel. Untuk mempelajari lebih lanjut, lihat [Relasi](https://orm.drizzle.team/docs/relations-v2) dalam dokumentasi Drizzle.

#### Transaksi Drizzle

Transaksi database adalah unit kerja yang diperlakukan oleh sistem manajemen database sebagai satu kesatuan, terlepas dari transaksi lainnya: semua perubahannya diterapkan, atau tidak ada satu pun yang diterapkan. Untuk mempelajari lebih lanjut, lihat [Database transaction](https://en.wikipedia.org/wiki/Database_transaction) di Wikipedia.

Untuk memulai [transaksi Drizzle](https://orm.drizzle.team/docs/transactions), panggil method `transaction()` dari database yang disuntikkan. Callback menerima objek transaksi (`tx`) yang mengekspos API query yang sama seperti database:

```typescript
async deactivate(id: number) {
  await this.db.transaction(async (tx) => {
    await tx.update(users).set({ isActive: false }).where(eq(users.id, id));
    await tx.delete(photos).where(eq(photos.userId, id));
  });
}
```

Jika callback melempar error atau memanggil `tx.rollback()`, transaksi akan di-rollback dan `transaction()` akan ditolak (reject) dengan error tersebut. Jika tidak, transaksi di-commit dan `transaction()` diselesaikan (resolve) dengan nilai yang dikembalikan oleh callback. Query yang termasuk dalam transaksi harus dijalankan melalui `tx`, bukan melalui database yang disuntikkan.

> info **Petunjuk** Untuk menjalankan kode dari beberapa provider dalam satu transaksi tanpa meneruskan `tx` ke mana-mana, sebarkan transaksi menggunakan `AsyncLocalStorage`. Package [`nestjs-cls`](/recipes/async-local-storage#nestjs-cls) menyediakan plugin transaksional dengan [Drizzle adapter](https://papooch.github.io/nestjs-cls/plugins/available-plugins/transactional/drizzle-orm-adapter) yang melakukan hal ini.

#### Repository kustom

Drizzle tidak memiliki lapisan repository: Anda membangun query dari database yang diinjeksikan dan definisi tabel. Untuk menyimpan query bagi suatu tabel di satu tempat, serta membuat class yang menggunakannya mudah diuji secara unit, Anda dapat menulis repository sendiri sebagai provider biasa:

```typescript
@@filename(users.repository)
import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { eq } from 'drizzle-orm';
import type { Database } from '../db/database.js';
import { users, type User } from '../db/schema.js';

@Injectable()
export class UsersRepository {
  constructor(
    @InjectDrizzle()
    private readonly db: Database,
  ) {}

  findActive(): Promise<User[]> {
    return this.db.select().from(users).where(eq(users.isActive, true));
  }

  async deactivate(id: number): Promise<void> {
    await this.db.update(users).set({ isActive: false }).where(eq(users.id, id));
  }
}
```

Daftarkan `UsersRepository` di dalam array `providers` pada `UsersModule`, lalu injeksikan ke dalam `UsersService` sebagai pengganti database. Dalam unit test, ganti dengan [provider kustom](/fundamentals/custom-providers) yang nilai `useValue`-nya adalah sebuah objek yang mengimplementasikan method yang dipanggil oleh service Anda, seperti `findActive()`.

> warning **Peringatan** Method repository melakukan query ke database yang diinjeksikan, bukan `tx` milik transaksi. Dengan connection pool, method tersebut berjalan pada koneksi yang berbeda dari transaksi yang dimulai di tempat lain dengan `db.transaction()`, sehingga tidak menjadi bagian dari transaksi tersebut. Untuk menjalankannya di dalam sebuah transaksi, terima `tx` sebagai parameter, atau propagasikan transaksi dengan `nestjs-cls` seperti yang dijelaskan di atas.

#### Migrasi

[Migrasi](https://orm.drizzle.team/docs/migrations) memperbarui schema database secara bertahap agar tetap sinkron dengan model data aplikasi, sambil mempertahankan data yang sudah ada. Untuk membuat dan menjalankan migrasi, Drizzle menyediakan CLI khusus, yaitu [Drizzle Kit](https://orm.drizzle.team/docs/kit-overview), yang membaca pengaturannya dari berkas `drizzle.config.ts` di direktori root proyek Anda:

```typescript
@@filename(drizzle.config)
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema.ts',
  out: './drizzle',
  dbCredentials: {
    url: process.env.DATABASE_URL!,
  },
});
```

Dengan adanya berkas tersebut, `npx drizzle-kit generate` membuat berkas migrasi SQL dari perubahan schema Anda, dan `npx drizzle-kit migrate` menerapkannya ke database.

Drizzle Kit berjalan di luar aplikasi Nest Anda, sehingga migrasi tidak dapat menggunakan dependency injection atau fitur khusus Nest lainnya. Drizzle Kit memuat berkas `.env` dari direktori tempat Anda menjalankannya, sehingga `process.env.DATABASE_URL` tersedia di dalam `drizzle.config.ts` tanpa `ConfigModule`. Variabel yang sudah diatur di environment memiliki prioritas lebih tinggi daripada berkas tersebut.

Sebagai gantinya, untuk menerapkan migrasi yang tertunda saat aplikasi mulai berjalan, buat database di dalam fungsi factory `forRootAsync()` dan terapkan migrasi di sana. Factory tersebut dapat bersifat `async`, dan Nest tidak akan membuat provider yang menginjeksikan database sampai factory tersebut selesai di-resolve:

```typescript
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';

DrizzleModule.forRootAsync({
  useFactory: async () => {
    const db = drizzle(process.env.DATABASE_URL!, { relations });
    await migrate(db, { migrationsFolder: './drizzle' });
    return { db };
  },
}),
```

> warning **Peringatan** Ketika beberapa instance aplikasi Anda berjalan secara bersamaan, masing-masing akan mencoba menerapkan migrasi. Pada deployment seperti itu, jalankan `drizzle-kit migrate` sebagai langkah terpisah dalam proses rilis Anda.

<app-banner-courses></app-banner-courses>

#### Beberapa database

Beberapa proyek memerlukan banyak koneksi database, dan `DrizzleModule` juga mendukung hal ini. Daftarkan setiap database dengan impor `DrizzleModule`-nya sendiri. Dalam kasus ini, setiap database kecuali satu harus memiliki nama:

```typescript
@Module({
  imports: [
    DrizzleModule.forRoot({
      drizzle,
      connection: process.env.DATABASE_URL!,
      relations,
    }),
    DrizzleModule.forRoot({
      name: 'analytics',
      drizzle,
      connection: process.env.ANALYTICS_DATABASE_URL!,
    }),
  ],
})
export class AppModule {}
```

> warning **Perhatian** Database yang didaftarkan tanpa `name` akan diberi nama `default`. Jangan daftarkan beberapa database tanpa nama, atau dengan nama yang sama: semuanya akan berbagi satu injection token, dan hanya salah satunya yang akan diinjeksikan.

Database-database tersebut tidak harus menggunakan driver yang sama: `analytics` bisa saja berupa berkas SQLite yang dibuka dengan fungsi `drizzle()` dari `drizzle-orm/better-sqlite3`. Untuk menginjeksikan database selain database default, teruskan namanya ke decorator `@InjectDrizzle()`:

```typescript
@Injectable()
export class ReportsService {
  constructor(
    @InjectDrizzle('analytics')
    private readonly analyticsDb: NodePgDatabase,
  ) {}
}
```

Anda juga dapat menginjeksikan database mana pun ke dalam factory provider dengan fungsi `getDrizzleToken()`, yang mengembalikan injection token dari database dengan nama yang diberikan:

```typescript
@Module({
  providers: [
    {
      provide: ReportsService,
      useFactory: (analyticsDb: NodePgDatabase) => {
        return new ReportsService(analyticsDb);
      },
      inject: [getDrizzleToken('analytics')],
    },
  ],
})
export class ReportsModule {}
```

#### Pengujian

Saat melakukan pengujian unit pada aplikasi, Anda biasanya ingin menghindari koneksi ke database agar rangkaian pengujian tetap independen dan cepat. Namun, class Anda bergantung pada database yang diinjeksikan dengan `@InjectDrizzle()`. Untuk mengatasi hal ini, ganti database dengan mock menggunakan [provider kustom](/fundamentals/custom-providers). Fungsi `getDrizzleToken()` mengembalikan injection token dari database default (atau dari database yang namanya Anda teruskan):

```typescript
@Module({
  providers: [
    UsersService,
    {
      provide: getDrizzleToken(),
      useValue: mockDb,
    },
  ],
})
export class UsersModule {}
```

Nest kini menginjeksikan objek `mockDb` di mana pun sebuah class meminta database dengan decorator `@InjectDrizzle()`. Query builder Drizzle bersifat chainable (misalnya, `select().from().where()`), sehingga mock harus mengimplementasikan setiap method dalam rantai yang dipanggil oleh kode Anda. Untuk apa pun yang lebih kompleks dari query sederhana, pindahkan query tersebut ke dalam [repository kustom](/data/drizzle#repository-kustom) lalu mock repository tersebut, atau jalankan pengujian ini terhadap database sungguhan.

#### Konfigurasi async

Untuk meneruskan opsi `DrizzleModule` secara asynchronous alih-alih statis, gunakan method `forRootAsync()`. Method ini mendukung beberapa cara untuk menyediakan opsi.

Salah satu pendekatannya adalah fungsi factory. Factory tersebut berperilaku seperti [provider asynchronous](/fundamentals/async-providers) lainnya: dapat bersifat `async`, dan dapat menginjeksikan dependensi melalui `inject`. Fungsi ini mengembalikan opsi yang sama seperti `forRoot()` (kecuali `name`), baik `drizzle` dan `connection` maupun sebuah instance `db`:

```typescript
DrizzleModule.forRootAsync({
  imports: [ConfigModule],
  useFactory: (configService: ConfigService) => ({
    drizzle,
    connection: configService.getOrThrow<string>('DATABASE_URL'),
    relations,
  }),
  inject: [ConfigService],
});
```

Sebagai alternatif, Anda dapat menggunakan sintaksis `useClass`:

```typescript
DrizzleModule.forRootAsync({
  imports: [ConfigModule],
  useClass: DrizzleConfigService,
});
```

Dengan konstruksi ini, `DrizzleModule` membuat instance `DrizzleConfigService`, me-resolve dependensinya dari module di dalam `imports`, lalu memanggil method `createDrizzleOptions()` miliknya untuk mendapatkan opsi. Oleh karena itu, `DrizzleConfigService` harus mengimplementasikan interface `DrizzleOptionsFactory`:

```typescript
@Injectable()
class DrizzleConfigService implements DrizzleOptionsFactory {
  constructor(private readonly configService: ConfigService) {}

  createDrizzleOptions(): DrizzleModuleFactoryOptions {
    return {
      drizzle,
      connection: this.configService.getOrThrow<string>('DATABASE_URL'),
      relations,
    };
  }
}
```

> info **Petunjuk** `createDrizzleOptions()` menerima nama database yang sedang didaftarkan (`undefined` untuk database default), sehingga satu class dapat mengonfigurasi beberapa database.

Untuk menggunakan kembali provider dari module lain alih-alih membuat instance `DrizzleConfigService` di dalam `DrizzleModule`, gunakan sintaksis `useExisting`:

```typescript
DrizzleModule.forRootAsync({
  imports: [DatabaseConfigModule],
  useExisting: DrizzleConfigService,
});
```

Cara ini bekerja seperti `useClass`, dengan satu perbedaan penting: `DrizzleModule` menggunakan kembali instance `DrizzleConfigService` yang diekspor oleh module yang diimpor (di sini, `DatabaseConfigModule`) alih-alih membuat instance baru.
