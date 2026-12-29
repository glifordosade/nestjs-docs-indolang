### MikroORM

[MikroORM](https://mikro-orm.io) adalah ORM TypeScript untuk Node.js yang didasarkan pada pola Data Mapper, Unit of Work, dan Identity Map. ORM ini mendukung MongoDB, MySQL, MariaDB, PostgreSQL, SQLite, Microsoft SQL Server, dan Oracle. Package `@mikro-orm/nestjs` mengintegrasikannya dengan Nest: mendaftarkan ORM dan `EntityManager`-nya sebagai provider, menyediakan injeksi repository, membuat request context untuk setiap request HTTP, dan menutup koneksi database saat aplikasi dimatikan.

Bab ini membahas bagian integrasi yang spesifik untuk Nest. Lihat [dokumentasi MikroORM](https://mikro-orm.io/docs) untuk pembahasan lengkap mengenai ORM itu sendiri.

> info **Catatan** `@mikro-orm/nestjs` adalah package pihak ketiga dan tidak dikelola oleh tim inti NestJS. Laporkan segala masalah pada library ini di [repository mikro-orm/nestjs](https://github.com/mikro-orm/nestjs).

> info **Petunjuk** Bab ini menargetkan MikroORM v7 dan `@mikro-orm/nestjs` v7. Jika Anda sedang melakukan upgrade dari MikroORM v6, lihat [panduan upgrade MikroORM v6 ke v7](https://mikro-orm.io/docs/upgrading-v6-to-v7).

#### Instalasi

Instal module Nest bersama dengan MikroORM, package decorator-nya, dan driver untuk database Anda. Bab ini menggunakan SQLite:

```bash
$ npm i @mikro-orm/nestjs @mikro-orm/core @mikro-orm/decorators @mikro-orm/sqlite
```

MikroORM menyediakan package driver untuk setiap database yang didukung, seperti `@mikro-orm/postgresql`, `@mikro-orm/mysql`, dan `@mikro-orm/mongodb`. Lihat [panduan quick start MikroORM](https://mikro-orm.io/docs/quick-start#installation) untuk daftar lengkapnya.

> info **Petunjuk** Sejak MikroORM v7, decorator tidak lagi diekspor dari `@mikro-orm/core`. Proyek Nest menggunakan decorator legacy (eksperimental), jadi impor decorator seperti `@Entity()` dan `@Property()` dari `@mikro-orm/decorators/legacy`. Impor `EntityManager`, `EntityRepository`, dan `MikroORM` dari package driver Anda (misalnya, `@mikro-orm/sqlite`), serta tipe lainnya (misalnya, symbol `EntityRepositoryType`) dari `@mikro-orm/core`. Cuplikan kode di bab ini menyertakan pernyataan impor yang relevan.

Setelah instalasi selesai, impor `MikroOrmModule` ke dalam root `AppModule`:

```typescript
// app.module.ts
import { Module } from '@nestjs/common';
import { MikroOrmModule } from '@mikro-orm/nestjs';
import { ReflectMetadataProvider } from '@mikro-orm/decorators/legacy';
import { SqliteDriver } from '@mikro-orm/sqlite';

@Module({
  imports: [
    MikroOrmModule.forRoot({
      driver: SqliteDriver,
      dbName: 'my-db-name.sqlite3',
      entities: ['./dist/**/*.entity.js'],
      entitiesTs: ['./src/**/*.entity.ts'],
      metadataProvider: ReflectMetadataProvider,
    }),
  ],
})
export class AppModule {}
```

Method `forRoot()` menerima objek konfigurasi yang sama dengan `MikroORM.init()`. Lihat [dokumentasi konfigurasi MikroORM](https://mikro-orm.io/docs/configuration) untuk daftar opsi lengkap. Pola glob `entities` dan `entitiesTs` memberi tahu MikroORM di mana menemukan berkas entity Anda: ia menggunakan `entitiesTs` saat berjalan dari sumber TypeScript dan `entities` saat berjalan dari JavaScript yang telah dikompilasi (lihat [penemuan berbasis folder](https://mikro-orm.io/docs/folder-based-discovery)).

> info **Petunjuk** Sejak MikroORM v7, `ReflectMetadataProvider` tidak lagi menjadi metadata provider default. Tetapkan secara eksplisit seperti yang ditunjukkan di atas agar MikroORM dapat menyimpulkan tipe property dari metadata yang dikeluarkan TypeScript untuk decorator legacy.

Selain itu, `forRoot()` mendukung opsi spesifik Nest berikut, yang semuanya dijelaskan nanti dalam bab ini:

<table>
  <tr>
    <td><code>autoLoadEntities</code></td>
    <td>Jika <code>true</code>, entity yang didaftarkan melalui <code>forFeature()</code> akan ditambahkan ke konfigurasi secara otomatis (default: <code>false</code>)</td>
  </tr>
  <tr>
    <td><code>registerRequestContext</code></td>
    <td>Jika <code>true</code>, mendaftarkan middleware yang membuat request context untuk setiap request HTTP (default: <code>true</code>)</td>
  </tr>
  <tr>
    <td><code>forRoutesPath</code></td>
    <td>Path route tempat middleware request context diterapkan (default: semua route)</td>
  </tr>
  <tr>
    <td><code>scope</code></td>
    <td><a href="/fundamentals/injection-scopes">Injection scope</a> dari provider <code>EntityManager</code> (default: <code>Scope.DEFAULT</code>)</td>
  </tr>
  <tr>
    <td><code>contextName</code></td>
    <td>Nama koneksi, wajib saat Anda terhubung ke <a href="/data/mikroorm#multiple-databases">beberapa database</a></td>
  </tr>
</table>

Sebagai alternatif, Anda dapat menyimpan konfigurasi dalam berkas `mikro-orm.config.ts` terpisah, yang juga digunakan oleh [MikroORM CLI](https://mikro-orm.io/docs/quick-start#setting-up-the-commandline-tool). Helper `defineConfig()` yang diekspor oleh package driver Anda akan mengatur opsi `driver` untuk Anda:

```typescript
// mikro-orm.config.ts
import { ReflectMetadataProvider } from '@mikro-orm/decorators/legacy';
import { defineConfig } from '@mikro-orm/sqlite';

export default defineConfig({
  dbName: 'my-db-name.sqlite3',
  entities: ['./dist/**/*.entity.js'],
  entitiesTs: ['./src/**/*.entity.ts'],
  metadataProvider: ReflectMetadataProvider,
});
```

Kemudian teruskan konfigurasi tersebut ke `forRoot()`. Sejak MikroORM v7, `forRoot()` tidak lagi menerima daftar argumen kosong, sehingga Anda harus meneruskan konfigurasi secara eksplisit:

```typescript
// app.module.ts
import { Module } from '@nestjs/common';
import { MikroOrmModule } from '@mikro-orm/nestjs';
import config from './mikro-orm.config.js';

@Module({
  imports: [MikroOrmModule.forRoot(config)],
})
export class AppModule {}
```

Setelah itu, objek `MikroORM` dan `EntityManager` tersedia untuk diinjeksikan di seluruh proyek, tanpa mengimpor module apa pun di tempat lain:

```typescript
import { Injectable } from '@nestjs/common';
import { EntityManager, MikroORM } from '@mikro-orm/sqlite';

@Injectable()
export class AppService {
  constructor(
    private readonly orm: MikroORM,
    private readonly em: EntityManager,
  ) {}
}
```

> info **Catatan** Impor `EntityManager` dan `MikroORM` dari package `@mikro-orm/<driver>`, di mana `<driver>` adalah `sqlite`, `postgresql`, `mysql`, atau driver mana pun yang Anda gunakan, untuk mendapatkan API khusus driver. Jika Anda memiliki `@mikro-orm/sql` yang terinstal sebagai dependensi, Anda juga dapat mengimpor `EntityManager` dari sana. Class generik yang diekspor oleh `@mikro-orm/core` juga terdaftar sebagai injection token.

#### Repository

MikroORM mendukung pola desain repository, sehingga setiap entity memiliki repository sendiri. Lihat [dokumentasi repository MikroORM](https://mikro-orm.io/docs/repositories) untuk detailnya. Untuk melanjutkan contoh, definisikan sebuah entity `Photo`:

```typescript
// photo/photo.entity.ts
import { Entity, PrimaryKey, Property } from '@mikro-orm/decorators/legacy';

@Entity()
export class Photo {
  @PrimaryKey()
  id: number;

  @Property()
  name: string;
}
```

> info **Petunjuk** Selain decorator, MikroORM dapat mendefinisikan entity dengan helper `defineEntity()` atau class `EntitySchema`. Pelajari lebih lanjut di [panduan mendefinisikan entity MikroORM](https://mikro-orm.io/docs/defining-entities).

Untuk menentukan repository mana yang didaftarkan dalam cakupan saat ini, gunakan method `forFeature()`:

```typescript
// photo/photo.module.ts
import { Module } from '@nestjs/common';
import { MikroOrmModule } from '@mikro-orm/nestjs';
import { Photo } from './photo.entity.js';
import { PhotoService } from './photo.service.js';
import { PhotoController } from './photo.controller.js';

@Module({
  imports: [MikroOrmModule.forFeature([Photo])],
  providers: [PhotoService],
  controllers: [PhotoController],
})
export class PhotoModule {}
```

> info **Catatan** Jangan daftarkan base entity Anda melalui `forFeature()`, karena tidak ada repository untuknya. Namun, base entity tetap perlu menjadi bagian dari konfigurasi ORM (misalnya, opsi `entities` pada `forRoot()`).

Kemudian impor `PhotoModule` ke dalam `AppModule` root:

```typescript
// app.module.ts
import { Module } from '@nestjs/common';
import { MikroOrmModule } from '@mikro-orm/nestjs';
import config from './mikro-orm.config.js';
import { PhotoModule } from './photo/photo.module.js';

@Module({
  imports: [MikroOrmModule.forRoot(config), PhotoModule],
})
export class AppModule {}
```

Anda sekarang dapat menginjeksi repository `Photo` ke dalam `PhotoService` menggunakan decorator `@InjectRepository()`:

```typescript
// photo/photo.service.ts
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@mikro-orm/nestjs';
import { EntityManager, EntityRepository } from '@mikro-orm/sqlite';
import { Photo } from './photo.entity.js';

@Injectable()
export class PhotoService {
  constructor(
    @InjectRepository(Photo)
    private readonly photoRepository: EntityRepository<Photo>,
    private readonly em: EntityManager,
  ) {}

  findAll(): Promise<Photo[]> {
    return this.photoRepository.findAll();
  }

  findOne(id: number): Promise<Photo | null> {
    return this.photoRepository.findOne({ id });
  }

  async create(name: string): Promise<Photo> {
    const photo = this.photoRepository.create({ name });
    await this.em.flush();
    return photo;
  }

  async remove(id: number): Promise<void> {
    const photo = await this.photoRepository.findOneOrFail({ id });
    await this.em.remove(photo).flush();
  }
}
```

Repository tidak memiliki method `persist()` atau `flush()`, sehingga operasi tulis dilakukan melalui `EntityManager`, yang mengimplementasikan pola [Unit of Work](https://mikro-orm.io/docs/unit-of-work). Method `create()` milik repository menandai entity baru untuk persistensi, dan `em.flush()` menulis semua perubahan yang tertunda ke database dalam satu transaksi.

#### Menggunakan custom repository

Untuk menambahkan method query Anda sendiri, extend `EntityRepository` dan arahkan entity ke class Anda melalui opsi `repository`:

```typescript
// author/author.entity.ts
import { EntityRepositoryType } from '@mikro-orm/core';
import { Entity, PrimaryKey, Property } from '@mikro-orm/decorators/legacy';
import { AuthorRepository } from './author.repository.js';

@Entity({ repository: () => AuthorRepository })
export class Author {
  // enables type inference in `em.getRepository()`
  [EntityRepositoryType]?: AuthorRepository;

  @PrimaryKey()
  id: number;

  @Property()
  name: string;
}
```

```typescript
// author/author.repository.ts
import { EntityRepository } from '@mikro-orm/sqlite';
import { Author } from './author.entity.js';

export class AuthorRepository extends EntityRepository<Author> {
  findByName(name: string): Promise<Author | null> {
    return this.findOne({ name });
  }
}
```

Ketika Anda meneruskan entity `Author` ke `forFeature()`, module tersebut juga mendaftarkan class custom repository itu sendiri sebagai provider. Oleh karena itu, Anda dapat menginjeksinya berdasarkan class-nya, tanpa decorator `@InjectRepository()`:

```typescript
@Injectable()
export class AuthorService {
  constructor(private readonly authorRepository: AuthorRepository) {}
}
```

#### Memuat entity secara otomatis

Menambahkan entity secara manual ke array `entities` pada konfigurasi dapat terasa merepotkan. Selain itu, mereferensikan entity dari root module melanggar batas domain aplikasi dan membocorkan detail implementasi ke bagian lain dari aplikasi. Path glob mengatasi masalah ini, tetapi tidak berfungsi ketika Anda melakukan bundle pada aplikasi Anda (misalnya, dalam [monorepo](/cli/monorepo)): MikroORM mencari berkas yang cocok pada saat runtime, dan bundle tidak memuatnya sebagai berkas terpisah.

Sebagai alternatif, Anda dapat memuat entity secara otomatis dengan mengatur property `autoLoadEntities` pada objek konfigurasi (yang diteruskan ke method `forRoot()`) ke `true`, seperti ditunjukkan di bawah ini:

```typescript
// app.module.ts
import { Module } from '@nestjs/common';
import { MikroOrmModule } from '@mikro-orm/nestjs';
import { ReflectMetadataProvider } from '@mikro-orm/decorators/legacy';
import { SqliteDriver } from '@mikro-orm/sqlite';

@Module({
  imports: [
    MikroOrmModule.forRoot({
      driver: SqliteDriver,
      dbName: 'my-db-name.sqlite3',
      metadataProvider: ReflectMetadataProvider,
      autoLoadEntities: true,
    }),
  ],
})
export class AppModule {}
```

Dengan opsi ini diaktifkan, setiap entity yang didaftarkan melalui method `forFeature()` secara otomatis ditambahkan ke array `entities` pada objek konfigurasi.

> info **Catatan** Entity yang tidak didaftarkan melalui method `forFeature()`, melainkan hanya direferensikan dari sebuah entity (melalui relasi), tidak akan disertakan oleh pengaturan `autoLoadEntities`.

> info **Catatan** `autoLoadEntities` tidak berpengaruh pada MikroORM CLI, yang tetap membutuhkan konfigurasi CLI dengan daftar lengkap entity. Namun, Anda dapat menggunakan glob di sana, karena CLI tidak menjalankan bundle Anda.

#### Konteks request

MikroORM menyimpan entity yang dimuat dalam sebuah [identity map](https://mikro-orm.io/docs/identity-map), yang tidak boleh dibagikan antar-request yang berjalan bersamaan. Setiap request membutuhkan fork tersendiri dari `EntityManager`, dengan identity map yang bersih. `MikroOrmModule` menangani hal ini untuk Anda: module ini mendaftarkan sebuah middleware untuk semua route yang menjalankan setiap HTTP request di dalam sebuah `RequestContext`. Di dalam konteks tersebut, `EntityManager` global yang Anda injeksikan (dan setiap repository yang bergantung padanya) secara transparan mendelegasikan ke fork milik request tersebut.

Di luar request context, MikroORM menolak menggunakan `EntityManager` global untuk operasi yang bergantung pada identity map, seperti `find()` atau `flush()`, dan melempar `ValidationError`. [Bagian selanjutnya](/data/mikroorm#handler-request-scoped-pada-queue) menunjukkan cara membuat konteks untuk kode yang tidak berjalan sebagai bagian dari HTTP request.

Untuk menerapkan middleware hanya pada sebagian route, atur opsi `forRoutesPath`. Untuk menonaktifkannya, atur `registerRequestContext` ke `false`. Sebagai contoh, alih-alih menggunakan middleware, Anda dapat membiarkan Nest membuat fork `EntityManager` untuk setiap request dengan menjadikan provider `EntityManager` [request-scoped](/fundamentals/injection-scopes):

```typescript
// app.module.ts
import { Module, Scope } from '@nestjs/common';
import { MikroOrmModule } from '@mikro-orm/nestjs';
import config from './mikro-orm.config.js';

@Module({
  imports: [
    MikroOrmModule.forRoot({
      ...config,
      registerRequestContext: false,
      scope: Scope.REQUEST,
    }),
  ],
})
export class AppModule {}
```

> warning **Peringatan** Dengan `scope: Scope.REQUEST`, setiap provider yang bergantung pada `EntityManager` (termasuk repository) juga menjadi request-scoped. Hal ini memengaruhi performa, seperti dijelaskan pada [bab injection scope](/fundamentals/injection-scopes#performance).

#### Handler request-scoped pada queue

Middleware hanya berjalan untuk HTTP request. Kode di luar alur tersebut, seperti consumer [queue](/application/queues) dan [tugas terjadwal](/application/task-scheduling), tidak memiliki request context, sehingga Anda perlu membuatnya sendiri.

Untuk method-method ini, gunakan decorator `@CreateRequestContext()`. Decorator ini membuat fork `EntityManager` dan menjalankan method `async` yang diberi decorator di dalam konteks baru. Decorator ini mencari `EntityManager` melalui property `orm` (instance `MikroORM`) atau property `em` (sebuah `EntityManager`) pada class, sehingga injeksikan salah satunya dengan nama tersebut:

```typescript
import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { CreateRequestContext } from '@mikro-orm/decorators/legacy';
import { MikroORM } from '@mikro-orm/sqlite';
import { Photo } from './photo.entity.js';

@Injectable()
export class PhotoStatsService {
  private readonly logger = new Logger(PhotoStatsService.name);

  constructor(private readonly orm: MikroORM) {}

  @Cron(CronExpression.EVERY_HOUR)
  @CreateRequestContext()
  async logPhotoCount() {
    // runs in a separate context, with its own identity map
    const count = await this.orm.em.count(Photo);
    this.logger.log(`Found ${count} photos`);
  }
}
```

> warning **Peringatan** Tempatkan `@CreateRequestContext()` tepat di atas method, di bawah decorator method lain seperti `@Cron()`. Decorator ini mengganti method dengan sebuah wrapper. Decorator yang berada di atasnya melampirkan metadata mereka ke wrapper tersebut, tetapi decorator yang berada di bawahnya melampirkan metadata mereka ke method asli, yang tidak pernah dilihat oleh Nest (dalam contoh ini, cron job tidak akan didaftarkan).

> info **Catatan** Sesuai namanya, decorator ini selalu membuat konteks baru, berbeda dengan alternatifnya `@EnsureRequestContext()`, yang hanya membuatnya jika method belum berjalan di dalam konteks lain. Sebelum MikroORM v6, `@CreateRequestContext()` bernama `@UseRequestContext()`, dan sebelum v7, decorator ini diekspor dari `@mikro-orm/core`.

#### Transaksi

MikroORM mengantrekan semua operasi tulis hingga Anda memanggil `em.flush()`, yang kemudian membungkusnya dalam satu transaksi. Untuk mengontrol batas transaksi sendiri, misalnya, untuk melakukan flush beberapa kali atau menggabungkan perubahan dengan query lain, gunakan method `em.transactional()`:

```typescript
import { Injectable } from '@nestjs/common';
import { EntityManager } from '@mikro-orm/sqlite';
import { Photo } from './photo.entity.js';

@Injectable()
export class PhotoService {
  constructor(private readonly em: EntityManager) {}

  async createMany(names: string[]): Promise<void> {
    await this.em.transactional(async (em) => {
      for (const name of names) {
        em.create(Photo, { name });
      }
    });
  }
}
```

Callback menerima sebuah fork `EntityManager` yang berjalan di dalam transaksi. Ketika callback selesai, MikroORM melakukan flush pada fork tersebut dan melakukan commit transaksi. Jika callback melempar error, MikroORM melakukan rollback transaksi dan melempar ulang error tersebut.

Sebagai alternatif, gunakan decorator `@Transactional()`, yang membungkus method `async` yang diberi decorator di dalam `em.transactional()`:

```typescript
import { Injectable } from '@nestjs/common';
import { Transactional } from '@mikro-orm/decorators/legacy';
import { EntityManager } from '@mikro-orm/sqlite';
import { Photo } from './photo.entity.js';

@Injectable()
export class PhotoService {
  constructor(private readonly em: EntityManager) {}

  @Transactional()
  async createMany(names: string[]): Promise<void> {
    for (const name of names) {
      this.em.create(Photo, { name });
    }
  }
}
```

Seperti `@CreateRequestContext()`, decorator ini menemukan `EntityManager` melalui property `em` atau `orm` pada class, dan kembali ke konteks saat ini jika class tidak memiliki keduanya. Ketika dipanggil di dalam transaksi lain, `em.transactional()` memulai transaksi bersarang (savepoint), sementara `@Transactional()` bergabung dengan transaksi yang ada secara default. Lihat [dokumentasi transaksi MikroORM](https://mikro-orm.io/docs/transactions) untuk opsi propagasi, tingkat isolasi, dan locking.

#### Serialisasi

Entity MikroORM memiliki method `toJSON()` yang menerapkan [aturan serialisasi](https://mikro-orm.io/docs/serializing) MikroORM: method ini menghilangkan property tersembunyi, menerapkan serializer property kustom, dan menserialisasi relasi yang telah di-populate sebagai objek bersarang serta relasi yang belum di-populate sebagai primary key-nya. Ketika sebuah route handler mengembalikan entity, Nest mengonversinya ke JSON, sehingga aturan-aturan ini berlaku secara otomatis.

> warning **Peringatan** Jangan gunakan [serializer bawaan Nest](/application/serialization) (`ClassSerializerInterceptor`) dengan entity MikroORM. Serializer tersebut bergantung pada `class-transformer`, yang tidak memahami wrapper yang digunakan MikroORM untuk relasi: ini menserialisasi struktur internal dari sebuah `Reference`, dan menelusuri `Collection` menyebabkan rekursi tak terbatas (error "Maximum call stack size exceeded").

Sebagai gantinya, konfigurasikan serialisasi pada entity dengan opsi MikroORM:

```typescript
// book/book.entity.ts
import { type Rel } from '@mikro-orm/core';
import { Entity, ManyToOne, PrimaryKey, Property } from '@mikro-orm/decorators/legacy';
import { Author } from '../author/author.entity.js';

@Entity()
export class Book {
  @PrimaryKey()
  id: number;

  @Property()
  title: string;

  @Property({ hidden: true }) // Equivalent of class-transformer's `@Exclude()`
  hiddenField: number = Date.now();

  @Property({ persist: false }) // Similar to class-transformer's `@Expose()`. Only exists in memory, but is serialized.
  count?: number;

  @ManyToOne(() => Author, {
    serializer: (author: Author) => author.name,
    serializedName: 'authorName',
  }) // Equivalent of class-transformer's `@Transform()`
  author: Rel<Author>;
}
```

> info **Petunjuk** Ketika entity saling mereferensikan satu sama lain, bungkus tipe relasi dalam `Rel<T>` (atau gunakan `Ref<T>`) dari `@mikro-orm/core`, dan teruskan entity target ke decorator relasi, seperti ditunjukkan di atas. Jika tidak, TypeScript akan memancarkan metadata decorator yang mereferensikan class terkait secara langsung. Pada proyek ESM, impor sirkular antar berkas entity kemudian gagal saat startup dengan `ReferenceError` (misalnya, "Cannot access 'Author' before initialization").

Untuk mengontrol serialisasi pada satu route handler, konversikan entity secara eksplisit dengan fungsi `serialize()`, yang diekspor oleh package driver Anda dan oleh `@mikro-orm/core`. Fungsi ini menerima opsi seperti `populate`, `exclude`, `fields`, dan `groups`:

```typescript
@Get(':id')
async findOne(@Param('id', ParseIntPipe) id: number) {
  const book = await this.em.findOneOrFail(Book, { id }, { populate: ['author'] });
  return serialize(book, { fields: ['title', 'author'] }); // { title: '...', authorName: '...' }
}
```

Untuk mendapatkan objek biasa dengan aturan default yang diterapkan, panggil `wrap(entity).toObject()`.

#### Beberapa database

Untuk terhubung ke beberapa database, panggil `MikroOrmModule.forRoot()` sekali untuk setiap database, dan berikan setiap koneksi sebuah `contextName` yang unik. Dalam pengaturan ini, atur `registerRequestContext` ke `false` pada setiap koneksi, karena middleware default hanya bekerja dengan satu koneksi tanpa nama. Sebagai gantinya, impor `MikroOrmModule.forMiddleware()` sekali. Middleware-nya membuat request context yang mencakup semua koneksi:

```typescript
// app.module.ts
import { Module } from '@nestjs/common';
import { MikroOrmModule } from '@mikro-orm/nestjs';
import { ReflectMetadataProvider } from '@mikro-orm/decorators/legacy';
import { SqliteDriver } from '@mikro-orm/sqlite';
import { Album } from './album/album.entity.js';
import { Photo } from './photo/photo.entity.js';

@Module({
  imports: [
    MikroOrmModule.forRoot({
      contextName: 'photos',
      registerRequestContext: false,
      driver: SqliteDriver,
      dbName: 'photos.sqlite3',
      entities: [Photo],
      metadataProvider: ReflectMetadataProvider,
    }),
    MikroOrmModule.forRoot({
      contextName: 'albums',
      registerRequestContext: false,
      driver: SqliteDriver,
      dbName: 'albums.sqlite3',
      entities: [Album],
      metadataProvider: ReflectMetadataProvider,
    }),
    MikroOrmModule.forMiddleware(),
  ],
})
export class AppModule {}
```

> warning **Perhatian** Jika Anda menggunakan `MikroOrmModule.forRootAsync()`, atur `contextName` di sebelah `useFactory`, bukan di dalam objek opsi yang dikembalikan oleh factory.

Dengan pengaturan ini, teruskan nama konteks ke method `forFeature()` dan decorator `@InjectRepository()`:

```typescript
// album/album.module.ts
@Module({
  imports: [MikroOrmModule.forFeature([Album], 'albums')],
  providers: [AlbumService],
})
export class AlbumModule {}
```

Untuk menginjeksi `MikroORM` atau `EntityManager` dari koneksi tertentu, gunakan decorator `@InjectMikroORM()` dan `@InjectEntityManager()`:

```typescript
// album/album.service.ts
import { Injectable } from '@nestjs/common';
import { InjectEntityManager, InjectMikroORM, InjectRepository } from '@mikro-orm/nestjs';
import { EntityManager, EntityRepository, MikroORM } from '@mikro-orm/sqlite';
import { Album } from './album.entity.js';

@Injectable()
export class AlbumService {
  constructor(
    @InjectRepository(Album, 'albums')
    private readonly albumRepository: EntityRepository<Album>,
    @InjectEntityManager('albums')
    private readonly em: EntityManager,
    @InjectMikroORM('albums')
    private readonly orm: MikroORM,
  ) {}
}
```

Untuk menginjeksi semua instance `MikroORM` yang terdaftar sebagai array, gunakan decorator `@InjectMikroORMs()`.

#### Pengujian

Saat melakukan unit testing aplikasi, Anda biasanya ingin menghindari koneksi database, yang menjaga suite pengujian tetap independen dan cepat. Namun, class Anda mungkin bergantung pada repository dan `EntityManager`. Untuk menyelesaikan dependensi class tersebut, sediakan implementasi mock menggunakan [custom provider](/fundamentals/custom-providers).

Package `@mikro-orm/nestjs` mengekspos fungsi `getRepositoryToken()` yang mengembalikan token injeksi yang telah disiapkan berdasarkan entity tertentu (misalnya, `'PhotoRepository'` untuk entity `Photo`), sehingga memungkinkan Anda melakukan mock pada repository. Untuk custom repository, gunakan class-nya sebagai token:

```typescript
import { Module } from '@nestjs/common';
import { getRepositoryToken } from '@mikro-orm/nestjs';
import { EntityManager } from '@mikro-orm/sqlite';
import { Photo } from './photo.entity.js';
import { PhotoService } from './photo.service.js';

@Module({
  providers: [
    PhotoService,
    {
      // or, for a custom repository: `provide: PhotoRepository`
      provide: getRepositoryToken(Photo),
      useValue: mockedRepository,
    },
    {
      provide: EntityManager,
      useValue: mockedEntityManager,
    },
  ],
})
export class PhotoModule {}
```

Sekarang objek `mockedRepository` diinjeksikan di mana pun sebuah class dalam module ini meminta repository `Photo` menggunakan decorator `@InjectRepository(Photo)`. Untuk [beberapa database](/data/mikroorm#beberapa-database), teruskan nama konteks sebagai argumen kedua, misalnya, `getRepositoryToken(Album, 'albums')`.

#### Konfigurasi async

Ketika Anda perlu meneruskan opsi module secara asinkron alih-alih statis, gunakan method `forRootAsync()`. Seperti kebanyakan dynamic module, Nest menyediakan beberapa teknik untuk konfigurasi async.

Salah satu tekniknya adalah menggunakan fungsi factory. Seperti [factory provider](/fundamentals/custom-providers#factory-providers-usefactory) lainnya, fungsi factory dapat bersifat `async` dan dapat menyuntikkan dependensi melalui `inject`:

```typescript
MikroOrmModule.forRootAsync({
  imports: [ConfigModule],
  useFactory: (configService: ConfigService) => ({
    dbName: configService.getOrThrow<string>('DB_NAME'),
    autoLoadEntities: true,
    metadataProvider: ReflectMetadataProvider,
  }),
  inject: [ConfigService],
  driver: SqliteDriver,
});
```

> warning **Peringatan** Tetapkan opsi `driver` di samping `useFactory`, seperti yang ditunjukkan di atas. Module perlu mengetahui driver sebelum memanggil factory, untuk mendaftarkan class `EntityManager` dan `MikroORM` khusus driver sebagai injection token. Tanpa opsi tersebut, menyuntikkan `EntityManager` dari package driver Anda akan gagal dengan error resolusi dependensi.

Sebagai alternatif, Anda dapat mengonfigurasi `MikroOrmModule` menggunakan class alih-alih factory, seperti yang ditunjukkan di bawah ini:

```typescript
MikroOrmModule.forRootAsync({
  useClass: MikroOrmConfigService,
  driver: SqliteDriver,
});
```

Konstruksi di atas membuat instance `MikroOrmConfigService` di dalam `MikroOrmModule`, dan menggunakannya untuk membuat objek opsi yang diperlukan. Dalam contoh ini, `MikroOrmConfigService` harus mengimplementasikan interface `MikroOrmOptionsFactory`, seperti yang ditunjukkan di bawah ini. `MikroOrmModule` memanggil method `createMikroOrmOptions()` pada objek instance dari class yang diberikan.

```typescript
import { Injectable } from '@nestjs/common';
import { MikroOrmModuleOptions, MikroOrmOptionsFactory } from '@mikro-orm/nestjs';
import { ReflectMetadataProvider } from '@mikro-orm/decorators/legacy';

@Injectable()
export class MikroOrmConfigService implements MikroOrmOptionsFactory {
  createMikroOrmOptions(): MikroOrmModuleOptions {
    return {
      dbName: 'my-db-name.sqlite3',
      autoLoadEntities: true,
      metadataProvider: ReflectMetadataProvider,
    };
  }
}
```

Untuk menggunakan kembali provider opsi yang sudah ada alih-alih membuat salinan privat di dalam `MikroOrmModule`, gunakan sintaks `useExisting`. Provider tersebut harus mengimplementasikan interface `MikroOrmOptionsFactory`, dan module yang tercantum dalam `imports` harus mengekspornya:

```typescript
MikroOrmModule.forRootAsync({
  imports: [DatabaseConfigModule],
  useExisting: MikroOrmConfigService,
  driver: SqliteDriver,
});
```

#### Penghentian aplikasi

`MikroOrmModule` menutup ORM dan koneksi basis datanya di lifecycle hook `onApplicationShutdown()`, yang dipanggil Nest saat Anda memanggil `app.close()`. Namun, secara default Nest tidak mendengarkan sinyal terminasi proses seperti `SIGTERM`, sehingga koneksi tidak ditutup ketika proses dihentikan. Untuk menutupnya juga dalam kasus tersebut, aktifkan [shutdown hook](/fundamentals/lifecycle-events#penutupan-aplikasi):

```typescript
// main.ts
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks();
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
```

#### Observabilitas

[NestJS Observe](https://www.observe.nestjs.com/?ref=docs-mikroorm 'NestJS Observe'), platform observabilitas resmi kami, merekam query MikroORM tanpa konfigurasi apa pun. Pada PostgreSQL, MySQL, dan MongoDB, SDK menginstrumentasi driver di bawahnya (`pg`, `mysql2`, atau `mongodb`, termasuk salinan bersarang yang diinstal MikroORM saat versi tidak cocok), sehingga setiap pernyataan menjadi span di bawah method provider yang menjalankannya, dengan nilainya dihapus, dan request yang lambat menunjukkan query mana yang sedang ditunggu. MariaDB, SQLite, dan SQL Server belum tercakup. Lihat [Query basis data dan HTTP keluar](/observability/sdk#query-basis-data-dan-http-keluar).

<figure><img src="https://www.observe.nestjs.com/docs/telemetry/sql.webp" alt="A query opened in the waterfall" /></figure>

#### Contoh

Untuk aplikasi lengkap yang menggunakan NestJS dengan MikroORM, lihat repository [nestjs-realworld-example-app](https://github.com/mikro-orm/nestjs-realworld-example-app) dan [nestjs-example-app](https://github.com/mikro-orm/nestjs-example-app).
