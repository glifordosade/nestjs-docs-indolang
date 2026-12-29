### TypeORM

Package `@nestjs/typeorm` mengintegrasikan [TypeORM](https://github.com/typeorm/typeorm) dengan Nest. TypeORM adalah salah satu Object Relational Mapper (ORM) paling matang yang tersedia untuk TypeScript. Karena ditulis dalam TypeScript, TypeORM terintegrasi dengan baik bersama Nest.

Untuk memulai, instal dependensi yang diperlukan. Bab ini menggunakan [MySQL](https://www.mysql.com/), tetapi TypeORM mendukung banyak basis data relasional lainnya, seperti PostgreSQL, Oracle, Microsoft SQL Server, dan SQLite, serta basis data NoSQL seperti MongoDB. Langkah-langkah dalam bab ini sama untuk setiap basis data yang didukung TypeORM; Anda hanya perlu menginstal library client untuk basis data Anda.

```bash
$ npm install --save @nestjs/typeorm typeorm mysql2
```

Setelah instalasi selesai, impor `TypeOrmModule` ke dalam root `AppModule`:

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

@Module({
  imports: [
    TypeOrmModule.forRoot({
      type: 'mysql',
      host: 'localhost',
      port: 3306,
      username: 'root',
      password: 'root',
      database: 'test',
      entities: [],
      synchronize: true,
    }),
  ],
})
export class AppModule {}
```

> warning **Peringatan** Jangan gunakan `synchronize: true` di produksi; jika tidak, Anda dapat kehilangan data produksi. Mematikannya di sana, misalnya dengan `synchronize: process.env.NODE_ENV !== 'production'`, tidak cukup dengan sendirinya: produksi kemudian tidak akan mendapatkan tabel sama sekali. Sebagai gantinya, buat schema-nya dengan [migrasi](/data/typeorm#migrasi).

> info **Petunjuk** Untuk menggunakan SQLite, instal `better-sqlite3` alih-alih `mysql2`, atur `type: 'better-sqlite3'`, dan atur `database` ke path file atau `':memory:'`. SQLite tidak memerlukan opsi `host`, `port`, `username`, dan `password`.

Method `forRoot()` menerima semua property konfigurasi yang didukung oleh [constructor `DataSource`](https://typeorm.io/docs/data-source/data-source-options#common-data-source-options) TypeORM. Method ini juga menerima property tambahan berikut:

<table>
  <tr>
    <td><code>retryAttempts</code></td>
    <td>Jumlah percobaan untuk terhubung ke basis data (default: <code>10</code>)</td>
  </tr>
  <tr>
    <td><code>retryDelay</code></td>
    <td>Jeda antar percobaan ulang koneksi, dalam milidetik (default: <code>3000</code>)</td>
  </tr>
  <tr>
    <td><code>toRetry</code></td>
    <td>Fungsi yang menerima error koneksi dan mengembalikan apakah perlu mencoba ulang. Secara default, setiap error dicoba ulang</td>
  </tr>
  <tr>
    <td><code>verboseRetryLog</code></td>
    <td>Jika <code>true</code>, pesan error disertakan dalam entri log untuk setiap percobaan ulang koneksi (default: <code>false</code>)</td>
  </tr>
  <tr>
    <td><code>autoLoadEntities</code></td>
    <td>Jika <code>true</code>, entity dimuat secara otomatis (default: <code>false</code>). Lihat <a href="/data/typeorm#auto-load-entities">Auto-load entity</a></td>
  </tr>
  <tr>
    <td><code>manualInitialization</code></td>
    <td>Jika <code>true</code>, data source tidak diinisialisasi selama inisialisasi module, sehingga tidak ada koneksi yang dibuat dan tidak ada migrasi yang dijalankan. Anda harus memanggil <code>DataSource.initialize()</code> sendiri dan menangani percobaan ulang jika diperlukan (default: <code>false</code>)</td>
  </tr>
</table>

> info **Petunjuk** Pelajari lebih lanjut tentang opsi yang tersedia di dokumentasi [opsi data source TypeORM](https://typeorm.io/docs/data-source/data-source-options).

Setelah ini selesai, Anda dapat menginjeksi objek `DataSource` dan `EntityManager` TypeORM di mana saja dalam proyek, tanpa mengimpor module apa pun. Contohnya:

```typescript
@@filename(app.module)
import { DataSource } from 'typeorm';

@Module({
  imports: [TypeOrmModule.forRoot(), UsersModule],
})
export class AppModule {
  constructor(private dataSource: DataSource) {}
}
@@switch
import { DataSource } from 'typeorm';

@Dependencies(DataSource)
@Module({
  imports: [TypeOrmModule.forRoot(), UsersModule],
})
export class AppModule {
  constructor(dataSource) {
    this.dataSource = dataSource;
  }
}
```

#### Pola repository

[TypeORM](https://github.com/typeorm/typeorm) mendukung **repository design pattern**, sehingga setiap entity memiliki repository sendiri. Anda memperoleh repository ini dari data source.

Untuk melanjutkan contoh, kita memerlukan setidaknya satu entity. Mari kita definisikan entity `User`.

```typescript
@@filename(user.entity)
import { Entity, Column, PrimaryGeneratedColumn } from 'typeorm';

@Entity()
export class User {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  firstName: string;

  @Column()
  lastName: string;

  @Column({ default: true })
  isActive: boolean;
}
```

> info **Petunjuk** Pelajari lebih lanjut tentang entity di [dokumentasi TypeORM](https://typeorm.io/docs/entity/entities/).

File entity `User` berada di direktori `users`, yang berisi semua file terkait `UsersModule`. Anda dapat menyimpan file model di mana pun Anda suka, tetapi kami menyarankan untuk menempatkannya di dekat **domain**-nya, dalam direktori module yang sesuai.

Untuk mulai menggunakan entity `User`, beri tahu TypeORM tentangnya dengan menambahkannya ke array `entities` di opsi `forRoot()` (kecuali Anda menggunakan path glob statis):

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from './users/user.entity.js';

@Module({
  imports: [
    TypeOrmModule.forRoot({
      type: 'mysql',
      host: 'localhost',
      port: 3306,
      username: 'root',
      password: 'root',
      database: 'test',
      entities: [User],
      synchronize: true,
    }),
  ],
})
export class AppModule {}
```

Selanjutnya, mari kita lihat `UsersModule`:

```typescript
@@filename(users.module)
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UsersService } from './users.service.js';
import { UsersController } from './users.controller.js';
import { User } from './user.entity.js';

@Module({
  imports: [TypeOrmModule.forFeature([User])],
  providers: [UsersService],
  controllers: [UsersController],
})
export class UsersModule {}
```

Module ini menggunakan method `forFeature()` untuk menentukan repository mana yang didaftarkan dalam scope saat ini. Dengan begitu, Anda dapat menginjeksi repository `User` ke dalam `UsersService` menggunakan decorator `@InjectRepository()`:

```typescript
@@filename(users.service)
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from './user.entity.js';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private usersRepository: Repository<User>,
  ) {}

  findAll(): Promise<User[]> {
    return this.usersRepository.find();
  }

  findOne(id: number): Promise<User | null> {
    return this.usersRepository.findOneBy({ id });
  }

  async remove(id: number): Promise<void> {
    await this.usersRepository.delete(id);
  }
}
@@switch
import { Injectable, Dependencies } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import { User } from './user.entity.js';

@Injectable()
@Dependencies(getRepositoryToken(User))
export class UsersService {
  constructor(usersRepository) {
    this.usersRepository = usersRepository;
  }

  findAll() {
    return this.usersRepository.find();
  }

  findOne(id) {
    return this.usersRepository.findOneBy({ id });
  }

  async remove(id) {
    await this.usersRepository.delete(id);
  }
}
```

> warning **Perhatian** Jangan lupa untuk mengimpor `UsersModule` ke dalam root `AppModule`.

Untuk menggunakan repository di luar module yang mengimpor `TypeOrmModule.forFeature()`, ekspor ulang provider yang dihasilkannya. Anda dapat melakukannya dengan mengekspor seluruh module:

```typescript
@@filename(users.module)
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from './user.entity.js';

@Module({
  imports: [TypeOrmModule.forFeature([User])],
  exports: [TypeOrmModule]
})
export class UsersModule {}
```

Sekarang, jika Anda mengimpor `UsersModule` ke dalam `UserHttpModule`, Anda dapat menggunakan `@InjectRepository(User)` di provider module tersebut:

```typescript
@@filename(users-http.module)
import { Module } from '@nestjs/common';
import { UsersModule } from './users.module.js';
import { UsersService } from './users.service.js';
import { UsersController } from './users.controller.js';

@Module({
  imports: [UsersModule],
  providers: [UsersService],
  controllers: [UsersController]
})
export class UserHttpModule {}
```

#### Relasi

Relasi adalah asosiasi antara dua tabel atau lebih, berdasarkan field umum dari masing-masing tabel, yang sering kali melibatkan primary key dan foreign key.

Ada tiga jenis relasi:

<table>
  <tr>
    <td><code>One-to-one</code></td>
    <td>Setiap baris di tabel utama memiliki satu dan hanya satu baris terkait di tabel asing. Gunakan decorator <code>@OneToOne()</code> untuk mendefinisikan jenis relasi ini.</td>
  </tr>
  <tr>
    <td><code>One-to-many / Many-to-one</code></td>
    <td>Setiap baris di tabel utama memiliki satu atau lebih baris terkait di tabel asing. Gunakan decorator <code>@OneToMany()</code> dan <code>@ManyToOne()</code> untuk mendefinisikan jenis relasi ini.</td>
  </tr>
  <tr>
    <td><code>Many-to-many</code></td>
    <td>Setiap baris di tabel utama memiliki banyak baris terkait di tabel asing, dan setiap baris di tabel asing memiliki banyak baris terkait di tabel utama. Gunakan decorator <code>@ManyToMany()</code> untuk mendefinisikan jenis relasi ini.</td>
  </tr>
</table>

Untuk mendefinisikan relasi dalam entity, gunakan **decorator** yang sesuai. Misalnya, untuk mendefinisikan bahwa setiap `User` dapat memiliki banyak foto, gunakan decorator `@OneToMany()`.

```typescript
@@filename(user.entity)
import { Entity, Column, PrimaryGeneratedColumn, OneToMany } from 'typeorm';
import { Photo } from '../photos/photo.entity.js';

@Entity()
export class User {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  firstName: string;

  @Column()
  lastName: string;

  @Column({ default: true })
  isActive: boolean;

  @OneToMany(type => Photo, photo => photo.user)
  photos: Photo[];
}
```

> info **Petunjuk** Untuk mempelajari lebih lanjut tentang relasi di TypeORM, kunjungi [dokumentasi TypeORM](https://typeorm.io/docs/relations/relations).

#### Auto-load entity

Menambahkan entity secara manual ke array `entities` pada opsi data source bisa terasa merepotkan. Selain itu, mereferensikan entity dari root module merusak batasan domain aplikasi dan membocorkan detail implementasi ke bagian lain aplikasi. Untuk menghindari hal ini, atur property `autoLoadEntities` dari objek opsi yang diteruskan ke `forRoot()` menjadi `true`:

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

@Module({
  imports: [
    TypeOrmModule.forRoot({
      ...
      autoLoadEntities: true,
    }),
  ],
})
export class AppModule {}
```

Dengan opsi ini diaktifkan, setiap entity yang didaftarkan melalui method `forFeature()` secara otomatis ditambahkan ke array `entities` pada opsi data source.

> warning **Peringatan** Entity yang tidak didaftarkan melalui `forFeature()`, dan hanya direferensikan dari entity lain (melalui relasi), tidak disertakan oleh pengaturan `autoLoadEntities`.

#### Memisahkan definisi entity

Anda dapat mendefinisikan entity beserta kolom-kolomnya secara langsung di dalam class model, menggunakan decorator. Sebagai alternatif, Anda dapat mendefinisikan entity beserta kolom-kolomnya di file terpisah menggunakan [entity schema](https://typeorm.io/docs/entity/separating-entity-definition).

```typescript
import { EntitySchema } from 'typeorm';
import { User } from './user.entity.js';

export const UserSchema = new EntitySchema<User>({
  name: 'User',
  target: User,
  columns: {
    id: {
      type: Number,
      primary: true,
      generated: true,
    },
    firstName: {
      type: String,
    },
    lastName: {
      type: String,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  relations: {
    photos: {
      type: 'one-to-many',
      target: 'Photo', // the name of the PhotoSchema
    },
  },
});
```

> warning **Peringatan** Jika Anda menyediakan opsi `target`, opsi `name` harus cocok dengan nama class target. Jika Anda tidak menyediakan `target`, Anda dapat menggunakan nama apa pun.

Nest memungkinkan Anda menggunakan instance `EntitySchema` di mana pun class entity diharapkan. Contohnya:

```typescript
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserSchema } from './user.schema.js';
import { UsersController } from './users.controller.js';
import { UsersService } from './users.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([UserSchema])],
  providers: [UsersService],
  controllers: [UsersController],
})
export class UsersModule {}
```

#### Transaksi TypeORM

[Transaksi basis data](https://en.wikipedia.org/wiki/Database_transaction) adalah unit kerja yang dilakukan terhadap basis data dan diperlakukan secara koheren serta andal, terpisah dari transaksi lain. Transaksi umumnya merepresentasikan perubahan apa pun dalam basis data.

Ada beberapa strategi untuk menangani [transaksi TypeORM](https://typeorm.io/docs/advanced-topics/transactions/). Kami merekomendasikan class `QueryRunner`, karena memberikan Anda kendali penuh atas transaksi.

Pertama, injeksikan objek `DataSource` ke dalam sebuah class seperti biasa:

```typescript
@Injectable()
export class UsersService {
  constructor(private dataSource: DataSource) {}
}
```

> info **Petunjuk** Class `DataSource` diimpor dari package `typeorm`.

Kemudian gunakan untuk membuat transaksi:

```typescript
async createMany(users: User[]) {
  const queryRunner = this.dataSource.createQueryRunner();

  await queryRunner.connect();
  await queryRunner.startTransaction();
  try {
    await queryRunner.manager.save(users[0]);
    await queryRunner.manager.save(users[1]);

    await queryRunner.commitTransaction();
  } catch (err) {
    // since we have errors, roll back the changes we made
    await queryRunner.rollbackTransaction();
  } finally {
    // you need to release a manually instantiated query runner
    await queryRunner.release();
  }
}
```

> info **Petunjuk** `dataSource` hanya digunakan untuk membuat `QueryRunner`. Namun, pengujian class ini mengharuskan mocking seluruh objek `DataSource`, yang mengekspos banyak method. Sebagai gantinya, kami merekomendasikan class factory pembantu (misalnya, `QueryRunnerFactory`) yang mengimplementasikan interface hanya dengan method yang diperlukan untuk mengelola transaksi. Hal ini membuat method tersebut mudah untuk di-mock.

<app-banner-observe></app-banner-observe>

Sebagai alternatif, Anda dapat menggunakan method `transaction()` bergaya callback dari objek `DataSource` (lihat [Creating and using transactions](https://typeorm.io/docs/advanced-topics/transactions/#creating-and-using-transactions) di dokumentasi TypeORM):

```typescript
async createMany(users: User[]) {
  await this.dataSource.transaction(async manager => {
    await manager.save(users[0]);
    await manager.save(users[1]);
  });
}
```

#### Subscriber

Dengan [subscriber](https://typeorm.io/docs/advanced-topics/listeners-and-subscribers#what-is-a-subscriber) TypeORM, Anda dapat mendengarkan event entity tertentu.

```typescript
import {
  DataSource,
  EntitySubscriberInterface,
  EventSubscriber,
  InsertEvent,
} from 'typeorm';
import { User } from './user.entity.js';

@EventSubscriber()
export class UserSubscriber implements EntitySubscriberInterface<User> {
  constructor(dataSource: DataSource) {
    dataSource.subscribers.push(this);
  }

  listenTo() {
    return User;
  }

  beforeInsert(event: InsertEvent<User>) {
    console.log(`BEFORE USER INSERTED: `, event.entity);
  }
}
```

> error **Peringatan** Event subscriber tidak dapat bersifat [request-scoped](/fundamentals/injection-scopes).

Sekarang, tambahkan class `UserSubscriber` ke array `providers`:

```typescript
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from './user.entity.js';
import { UsersController } from './users.controller.js';
import { UsersService } from './users.service.js';
import { UserSubscriber } from './user.subscriber.js';

@Module({
  imports: [TypeOrmModule.forFeature([User])],
  providers: [UsersService, UserSubscriber],
  controllers: [UsersController],
})
export class UsersModule {}
```

#### Migrasi

[Migrasi](https://typeorm.io/docs/advanced-topics/migrations/) menyediakan cara untuk memperbarui schema basis data secara bertahap agar tetap sinkron dengan model data aplikasi sambil mempertahankan data yang ada di basis data. Untuk membuat, menjalankan, dan mengembalikan migrasi, TypeORM menyediakan [CLI](https://typeorm.io/docs/advanced-topics/migrations/#creating-a-new-migration) khusus.

Untuk menerapkan migrasi yang tertunda saat aplikasi dimulai, arahkan `migrations` ke file migrasi yang telah dikompilasi dan atur `migrationsRun`, dengan `synchronize` dinonaktifkan:

```typescript
TypeOrmModule.forRoot({
  // ...connection options
  entities: [User],
  migrations: ['dist/migrations/*.js'],
  migrationsRun: true,
  synchronize: false,
}),
```

Sebagai alternatif, jalankan migrasi tersebut dengan TypeORM CLI (`typeorm migration:run`) sebagai langkah deployment sebelum versi baru dimulai.

Class migrasi terpisah dari kode sumber aplikasi Nest, dan TypeORM mengelola lifecycle-nya. Oleh karena itu, Anda tidak dapat menggunakan dependency injection atau fitur khusus Nest lainnya di dalam migrasi. Untuk mempelajari lebih lanjut, lihat [panduan migrasi](https://typeorm.io/docs/advanced-topics/migrations/) di dokumentasi TypeORM.

#### Multiple database

Beberapa proyek memerlukan beberapa koneksi database, yang juga didukung oleh module ini. Untuk bekerja dengan beberapa koneksi, buat koneksinya terlebih dahulu. Dalam hal ini, setiap data source selain yang default harus memiliki **nama** yang unik.

Misalkan Anda memiliki entity `Album` yang disimpan di databasenya sendiri.

```typescript
const defaultOptions = {
  type: 'postgres' as const,
  port: 5432,
  username: 'user',
  password: 'password',
  database: 'db',
  synchronize: true,
};

@Module({
  imports: [
    TypeOrmModule.forRoot({
      ...defaultOptions,
      host: 'user_db_host',
      entities: [User],
    }),
    TypeOrmModule.forRoot({
      ...defaultOptions,
      name: 'albumsConnection',
      host: 'album_db_host',
      entities: [Album],
    }),
  ],
})
export class AppModule {}
```

> warning **Perhatian** Jika Anda tidak menetapkan `name` untuk sebuah data source, namanya adalah `default`. Jangan mendaftarkan beberapa data source tanpa nama, atau dengan nama yang sama; jika tidak, satu sama lain akan saling menimpa.

> warning **Perhatian** Jika Anda menggunakan `TypeOrmModule.forRootAsync()`, Anda **juga** harus menetapkan nama data source di luar `useFactory`. Sebagai contoh:
>
> ```typescript
> TypeOrmModule.forRootAsync({
>   name: 'albumsConnection',
>   useFactory: ...,
>   inject: ...,
> }),
> ```
>
> Untuk detail selengkapnya, lihat [nestjs/typeorm issue #86](https://github.com/nestjs/typeorm/issues/86).

Pada titik ini, entity `User` dan `Album` masing-masing terdaftar dengan data source-nya sendiri. Dengan pengaturan ini, Anda harus memberi tahu method `TypeOrmModule.forFeature()` dan decorator `@InjectRepository()` mengenai data source mana yang harus digunakan. Jika Anda tidak meneruskan nama data source, data source `default` yang akan digunakan.

```typescript
@Module({
  imports: [
    TypeOrmModule.forFeature([User]),
    TypeOrmModule.forFeature([Album], 'albumsConnection'),
  ],
})
export class AppModule {}
```

Anda juga dapat menyuntikkan `DataSource` atau `EntityManager` untuk data source tertentu:

```typescript
@Injectable()
export class AlbumsService {
  constructor(
    @InjectDataSource('albumsConnection')
    private dataSource: DataSource,
    @InjectEntityManager('albumsConnection')
    private entityManager: EntityManager,
  ) {}
}
```

Anda juga dapat menyuntikkan `DataSource` mana pun ke dalam factory provider dengan menggunakan fungsi `getDataSourceToken()`:

```typescript
@Module({
  providers: [
    {
      provide: AlbumsService,
      useFactory: (albumsConnection: DataSource) => {
        return new AlbumsService(albumsConnection);
      },
      inject: [getDataSourceToken('albumsConnection')],
    },
  ],
})
export class AlbumsModule {}
```

#### Pengujian

Saat melakukan unit test pada sebuah aplikasi, Anda biasanya ingin menghindari koneksi ke database agar rangkaian pengujian tetap independen dan secepat mungkin. Namun, class Anda mungkin bergantung pada repository yang diperoleh dari instance data source. Solusinya adalah membuat mock repository menggunakan [custom provider](/fundamentals/custom-providers). Setiap repository yang terdaftar secara otomatis direpresentasikan oleh token `<EntityName>Repository`, di mana `EntityName` adalah nama class entity Anda.

Package `@nestjs/typeorm` mengekspor fungsi `getRepositoryToken()`, yang mengembalikan token ini untuk entity tertentu. Untuk data source yang diberi nama, teruskan nama data source sebagai argumen kedua.

```typescript
@Module({
  providers: [
    UsersService,
    {
      provide: getRepositoryToken(User),
      useValue: mockRepository,
    },
  ],
})
export class UsersModule {}
```

Sekarang `mockRepository` digunakan sebagai repository `User`. Setiap kali sebuah class menyuntikkannya dengan `@InjectRepository(User)`, Nest menyediakan objek `mockRepository` yang terdaftar.

#### Konfigurasi async

Anda mungkin ingin meneruskan opsi module secara async alih-alih secara statis. Dalam hal ini, gunakan method `forRootAsync()`, yang mendukung beberapa cara untuk menyediakan konfigurasi async.

Salah satu pendekatannya adalah menggunakan fungsi factory:

```typescript
TypeOrmModule.forRootAsync({
  useFactory: () => ({
    type: 'mysql',
    host: 'localhost',
    port: 3306,
    username: 'root',
    password: 'root',
    database: 'test',
    entities: [],
    synchronize: true,
  }),
});
```

Factory ini berperilaku seperti [asynchronous provider](/fundamentals/async-providers) lainnya (misalnya, dapat bersifat `async`, dan dapat menyuntikkan dependensi melalui `inject`).

```typescript
TypeOrmModule.forRootAsync({
  imports: [ConfigModule],
  useFactory: (configService: ConfigService) => ({
    type: 'mysql',
    host: configService.get('HOST'),
    port: +configService.get('PORT'),
    username: configService.get('USERNAME'),
    password: configService.get('PASSWORD'),
    database: configService.get('DATABASE'),
    entities: [],
    synchronize: true,
  }),
  inject: [ConfigService],
});
```

Sebagai alternatif, Anda dapat menggunakan sintaksis `useClass`:

```typescript
TypeOrmModule.forRootAsync({
  useClass: TypeOrmConfigService,
});
```

Konstruksi di atas menginstansiasi `TypeOrmConfigService` di dalam `TypeOrmModule` dan menggunakannya untuk membuat objek opsi dengan memanggil `createTypeOrmOptions()`. Ini berarti `TypeOrmConfigService` harus mengimplementasikan interface `TypeOrmOptionsFactory`:

```typescript
@Injectable()
export class TypeOrmConfigService implements TypeOrmOptionsFactory {
  createTypeOrmOptions(): TypeOrmModuleOptions {
    return {
      type: 'mysql',
      host: 'localhost',
      port: 3306,
      username: 'root',
      password: 'root',
      database: 'test',
      entities: [],
      synchronize: true,
    };
  }
}
```

Untuk menggunakan kembali provider yang diimpor dari module lain alih-alih membuat `TypeOrmConfigService` di dalam `TypeOrmModule`, gunakan sintaksis `useExisting`:

```typescript
TypeOrmModule.forRootAsync({
  imports: [ConfigModule],
  useExisting: ConfigService,
});
```

Ini bekerja sama seperti `useClass`, dengan satu perbedaan penting: `TypeOrmModule` mencari di module yang diimpor untuk menggunakan kembali `ConfigService` yang sudah ada alih-alih menginstansiasi yang baru.

> info **Petunjuk** Definisikan property `name` pada level yang sama dengan property `useFactory`, `useClass`, atau `useExisting`. Ini memungkinkan Nest mendaftarkan data source di bawah token injeksi yang sesuai.

#### Custom DataSource Factory

Bersama dengan konfigurasi async (`useFactory`, `useClass`, atau `useExisting`), Anda dapat secara opsional menentukan fungsi `dataSourceFactory` untuk menyediakan data source TypeORM Anda sendiri alih-alih membiarkan `TypeOrmModule` membuatnya.

`dataSourceFactory` menerima `DataSourceOptions` TypeORM yang diselesaikan oleh konfigurasi async dan mengembalikan sebuah `Promise` yang menghasilkan `DataSource` TypeORM. Jika data source yang dikembalikan belum diinisialisasi, `TypeOrmModule` akan menginisialisasinya (kecuali `manualInitialization` ditetapkan).

```typescript
TypeOrmModule.forRootAsync({
  imports: [ConfigModule],
  inject: [ConfigService],
  // Use useFactory, useClass, or useExisting
  // to configure the DataSourceOptions.
  useFactory: (configService: ConfigService) => ({
    type: 'mysql',
    host: configService.get('HOST'),
    port: +configService.get('PORT'),
    username: configService.get('USERNAME'),
    password: configService.get('PASSWORD'),
    database: configService.get('DATABASE'),
    entities: [],
    synchronize: true,
  }),
  // dataSourceFactory receives the configured DataSourceOptions
  // and returns a Promise<DataSource>.
  dataSourceFactory: async (options) => {
    const dataSource = await new DataSource(options!).initialize();
    return dataSource;
  },
});
```

> info **Petunjuk** Class `DataSource` diimpor dari package `typeorm`.

#### Contoh

Contoh yang dapat dijalankan tersedia di [aplikasi contoh TypeORM](https://github.com/nestjs/nest/tree/master/sample/05-sql-typeorm) di dalam repository NestJS.

<app-banner-enterprise></app-banner-enterprise>
