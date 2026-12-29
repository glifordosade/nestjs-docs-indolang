### Sequelize

Package `@nestjs/sequelize` mengintegrasikan ORM [Sequelize](https://sequelize.org/) dengan Nest. Package ini juga menggunakan package [sequelize-typescript](https://github.com/RobinBuschmann/sequelize-typescript), yang menyediakan decorator untuk mendefinisikan model secara deklaratif.

Untuk mulai menggunakannya, pertama-tama kita instal dependensi yang diperlukan. Pada bab ini, kita akan mendemonstrasikan penggunaan DBMS Relasional populer [MySQL](https://www.mysql.com/), namun Sequelize mendukung banyak basis data relasional, seperti PostgreSQL, MySQL, Microsoft SQL Server, SQLite, dan MariaDB. Prosedur yang kita bahas dalam bab ini akan sama untuk basis data mana pun yang didukung oleh Sequelize. Anda cukup menginstal library API klien yang terkait untuk basis data pilihan Anda.

```bash
$ npm install --save @nestjs/sequelize sequelize sequelize-typescript mysql2
$ npm install --save-dev @types/sequelize
```

Setelah proses instalasi selesai, kita dapat mengimpor `SequelizeModule` ke dalam root `AppModule`.

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { SequelizeModule } from '@nestjs/sequelize';

@Module({
  imports: [
    SequelizeModule.forRoot({
      dialect: 'mysql',
      host: 'localhost',
      port: 3306,
      username: 'root',
      password: 'root',
      database: 'test',
      models: [],
    }),
  ],
})
export class AppModule {}
```

Method `forRoot()` mendukung semua property konfigurasi yang diekspos oleh constructor Sequelize ([baca selengkapnya](https://sequelize.org/docs/v6/getting-started/#connecting-to-a-database)). Selain itu, terdapat beberapa property konfigurasi tambahan yang dijelaskan di bawah ini.

<table>
  <tr>
    <td><code>retryAttempts</code></td>
    <td>Jumlah percobaan untuk terhubung ke basis data (default: <code>10</code>)</td>
  </tr>
  <tr>
    <td><code>retryDelay</code></td>
    <td>Jeda antar percobaan koneksi ulang (ms) (default: <code>3000</code>)</td>
  </tr>
  <tr>
    <td><code>autoLoadModels</code></td>
    <td>Jika <code>true</code>, model akan dimuat secara otomatis (default: <code>false</code>)</td>
  </tr>
  <tr>
    <td><code>autoCloseConnection</code></td>
    <td>Jika <code>true</code>, koneksi akan ditutup saat aplikasi dimatikan (default: <code>true</code>)</td>
  </tr>
  <tr>
    <td><code>synchronize</code></td>
    <td>Jika <code>true</code>, model yang dimuat secara otomatis akan disinkronkan (default: <code>true</code>)</td>
  </tr>
</table>

Setelah ini selesai, objek `Sequelize` akan tersedia untuk di-inject di seluruh proyek (tanpa perlu mengimpor module apa pun), contohnya:

```typescript
@@filename(app.service)
import { Injectable } from '@nestjs/common';
import { Sequelize } from 'sequelize-typescript';

@Injectable()
export class AppService {
  constructor(private sequelize: Sequelize) {}
}
@@switch
import { Injectable } from '@nestjs/common';
import { Sequelize } from 'sequelize-typescript';

@Dependencies(Sequelize)
@Injectable()
export class AppService {
  constructor(sequelize) {
    this.sequelize = sequelize;
  }
}
```

#### Model

Sequelize mengimplementasikan pola Active Record. Dengan pola ini, Anda menggunakan class model secara langsung untuk berinteraksi dengan basis data. Untuk melanjutkan contoh, kita memerlukan setidaknya satu model. Mari kita definisikan model `User`.

```typescript
@@filename(user.model)
import { Column, Model, Table } from 'sequelize-typescript';

@Table
export class User extends Model {
  @Column
  firstName: string;

  @Column
  lastName: string;

  @Column({ defaultValue: true })
  isActive: boolean;
}
```

> info **Petunjuk** Pelajari lebih lanjut tentang decorator yang tersedia [di sini](https://github.com/RobinBuschmann/sequelize-typescript#column).

Berkas model `User` berada di dalam direktori `users`. Direktori ini berisi semua berkas yang berkaitan dengan `UsersModule`. Anda dapat menentukan di mana menyimpan berkas model Anda, namun kami menyarankan untuk membuatnya dekat dengan **domain**-nya, di direktori module yang sesuai.

Untuk mulai menggunakan model `User`, kita perlu memberi tahu Sequelize tentangnya dengan memasukkannya ke dalam array `models` pada opsi method `forRoot()` di module:

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { SequelizeModule } from '@nestjs/sequelize';
import { User } from './users/user.model.js';

@Module({
  imports: [
    SequelizeModule.forRoot({
      dialect: 'mysql',
      host: 'localhost',
      port: 3306,
      username: 'root',
      password: 'root',
      database: 'test',
      models: [User],
    }),
  ],
})
export class AppModule {}
```

Selanjutnya, mari kita lihat `UsersModule`:

```typescript
@@filename(users.module)
import { Module } from '@nestjs/common';
import { SequelizeModule } from '@nestjs/sequelize';
import { User } from './user.model.js';
import { UsersController } from './users.controller.js';
import { UsersService } from './users.service.js';

@Module({
  imports: [SequelizeModule.forFeature([User])],
  providers: [UsersService],
  controllers: [UsersController],
})
export class UsersModule {}
```

Module ini menggunakan method `forFeature()` untuk mendefinisikan model mana yang didaftarkan pada cakupan saat ini. Dengan begitu, kita dapat meng-inject `UserModel` ke dalam `UsersService` menggunakan decorator `@InjectModel()`:

```typescript
@@filename(users.service)
import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { User } from './user.model.js';

@Injectable()
export class UsersService {
  constructor(
    @InjectModel(User)
    private userModel: typeof User,
  ) {}

  async findAll(): Promise<User[]> {
    return this.userModel.findAll();
  }

  findOne(id: string): Promise<User> {
    return this.userModel.findOne({
      where: {
        id,
      },
    });
  }

  async remove(id: string): Promise<void> {
    const user = await this.findOne(id);
    await user.destroy();
  }
}
@@switch
import { Injectable, Dependencies } from '@nestjs/common';
import { getModelToken } from '@nestjs/sequelize';
import { User } from './user.model.js';

@Injectable()
@Dependencies(getModelToken(User))
export class UsersService {
  constructor(usersRepository) {
    this.usersRepository = usersRepository;
  }

  async findAll() {
    return this.userModel.findAll();
  }

  findOne(id) {
    return this.userModel.findOne({
      where: {
        id,
      },
    });
  }

  async remove(id) {
    const user = await this.findOne(id);
    await user.destroy();
  }
}
```

> warning **Perhatian** Jangan lupa untuk mengimpor `UsersModule` ke dalam root `AppModule`.

Jika Anda ingin menggunakan model di luar module yang mengimpor `SequelizeModule.forFeature`, Anda perlu mengekspor ulang provider yang dihasilkannya.
Anda dapat melakukannya dengan mengekspor seluruh module, seperti ini:

```typescript
@@filename(users.module)
import { Module } from '@nestjs/common';
import { SequelizeModule } from '@nestjs/sequelize';
import { User } from './user.entity.js';

@Module({
  imports: [SequelizeModule.forFeature([User])],
  exports: [SequelizeModule]
})
export class UsersModule {}
```

Sekarang jika kita mengimpor `UsersModule` di `UserHttpModule`, kita dapat menggunakan `@InjectModel(User)` di dalam provider pada module tersebut.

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

Relasi adalah asosiasi yang dibangun di antara dua tabel atau lebih. Relasi didasarkan pada field yang sama dari masing-masing tabel, yang sering kali melibatkan primary key dan foreign key.

Ada tiga jenis relasi:

<table>
  <tr>
    <td><code>One-to-one</code></td>
    <td>Setiap baris pada tabel utama memiliki satu dan hanya satu baris terkait pada tabel asing</td>
  </tr>
  <tr>
    <td><code>One-to-many / Many-to-one</code></td>
    <td>Setiap baris pada tabel utama memiliki satu atau lebih baris terkait pada tabel asing</td>
  </tr>
  <tr>
    <td><code>Many-to-many</code></td>
    <td>Setiap baris pada tabel utama memiliki banyak baris terkait pada tabel asing, dan setiap record pada tabel asing memiliki banyak baris terkait pada tabel utama</td>
  </tr>
</table>

Untuk mendefinisikan relasi di dalam model, gunakan **decorator** yang sesuai. Contohnya, untuk mendefinisikan bahwa setiap `User` dapat memiliki banyak foto, gunakan decorator `@HasMany()`.

```typescript
@@filename(user.model)
import { Column, Model, Table, HasMany } from 'sequelize-typescript';
import { Photo } from '../photos/photo.model.js';

@Table
export class User extends Model {
  @Column
  firstName: string;

  @Column
  lastName: string;

  @Column({ defaultValue: true })
  isActive: boolean;

  @HasMany(() => Photo)
  photos: Photo[];
}
```

> info **Petunjuk** Untuk mempelajari lebih lanjut tentang asosiasi di Sequelize, baca bab [ini](https://github.com/RobinBuschmann/sequelize-typescript#model-association).

#### Muat otomatis model

Menambahkan model secara manual ke dalam array `models` pada opsi koneksi bisa terasa merepotkan. Selain itu, mereferensikan model dari root module akan melanggar batasan domain aplikasi dan menyebabkan kebocoran detail implementasi ke bagian lain aplikasi. Untuk mengatasi masalah ini, muat model secara otomatis dengan mengatur property `autoLoadModels` dan `synchronize` pada objek konfigurasi (yang diteruskan ke method `forRoot()`) menjadi `true`, seperti yang ditunjukkan di bawah ini:

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { SequelizeModule } from '@nestjs/sequelize';

@Module({
  imports: [
    SequelizeModule.forRoot({
      ...
      autoLoadModels: true,
      synchronize: true,
    }),
  ],
})
export class AppModule {}
```

Dengan opsi tersebut ditetapkan, setiap model yang didaftarkan melalui method `forFeature()` akan secara otomatis ditambahkan ke dalam array `models` pada objek konfigurasi.

> warning **Peringatan** Perhatikan bahwa model yang tidak didaftarkan melalui method `forFeature()`, melainkan hanya direferensikan dari model (melalui asosiasi), tidak akan disertakan.

#### Transaksi Sequelize

Transaksi basis data melambangkan satu unit kerja yang dilakukan dalam sistem manajemen basis data terhadap suatu basis data, dan diperlakukan secara koheren serta andal terlepas dari transaksi lainnya. Secara umum, transaksi merepresentasikan perubahan apa pun dalam basis data ([pelajari lebih lanjut](https://en.wikipedia.org/wiki/Database_transaction)).

Ada berbagai strategi berbeda untuk menangani [transaksi Sequelize](https://sequelize.org/docs/v6/other-topics/transactions/). Di bawah ini adalah contoh implementasi transaksi terkelola (auto-callback).

Pertama, kita perlu meng-inject objek `Sequelize` ke dalam sebuah class dengan cara biasa:

```typescript
@Injectable()
export class UsersService {
  constructor(private sequelize: Sequelize) {}
}
```

> info **Petunjuk** Class `Sequelize` diimpor dari package `sequelize-typescript`.

Sekarang, kita dapat menggunakan objek ini untuk membuat sebuah transaksi.

```typescript
async createMany() {
  try {
    await this.sequelize.transaction(async t => {
      const transactionHost = { transaction: t };

      await this.userModel.create(
          { firstName: 'Abraham', lastName: 'Lincoln' },
          transactionHost,
      );
      await this.userModel.create(
          { firstName: 'John', lastName: 'Boothe' },
          transactionHost,
      );
    });
  } catch (err) {
    // Transaction has been rolled back
    // err is whatever rejected the promise chain returned to the transaction callback
  }
}
```

> info **Petunjuk** Perhatikan bahwa instance `Sequelize` hanya digunakan untuk memulai transaksi. Namun, untuk menguji class ini diperlukan mocking terhadap seluruh objek `Sequelize` (yang mengekspos banyak method). Oleh karena itu, kami menyarankan penggunaan class factory pembantu (misalnya, `TransactionRunner`) dan mendefinisikan interface dengan sekumpulan method terbatas yang diperlukan untuk mengelola transaksi. Teknik ini membuat mocking terhadap method-method tersebut menjadi cukup mudah.

#### Migrasi

[Migrasi](https://sequelize.org/docs/v6/other-topics/migrations/) menyediakan cara untuk memperbarui schema basis data secara bertahap agar tetap sinkron dengan model data aplikasi sambil tetap mempertahankan data yang ada di dalam basis data. Untuk membuat, menjalankan, dan mengembalikan migrasi, Sequelize menyediakan [CLI](https://sequelize.org/docs/v6/other-topics/migrations/#installing-the-cli) khusus.

Class migrasi terpisah dari kode sumber aplikasi Nest. Lifecycle-nya dikelola oleh CLI Sequelize. Oleh karena itu, Anda tidak dapat memanfaatkan dependency injection dan fitur khusus Nest lainnya pada migrasi. Untuk mempelajari lebih lanjut tentang migrasi, ikuti panduan di [dokumentasi Sequelize](https://sequelize.org/docs/v6/other-topics/migrations/#installing-the-cli).

<app-banner-courses></app-banner-courses>

#### Beberapa basis data

Beberapa proyek memerlukan lebih dari satu koneksi basis data. Hal ini juga dapat dicapai dengan module ini. Untuk bekerja dengan beberapa koneksi, pertama-tama buat koneksinya. Dalam hal ini, penamaan koneksi menjadi **wajib**.

Misalkan Anda memiliki entity `Album` yang disimpan di basis datanya sendiri.

```typescript
const defaultOptions = {
  dialect: 'postgres',
  port: 5432,
  username: 'user',
  password: 'password',
  database: 'db',
  synchronize: true,
};

@Module({
  imports: [
    SequelizeModule.forRoot({
      ...defaultOptions,
      host: 'user_db_host',
      models: [User],
    }),
    SequelizeModule.forRoot({
      ...defaultOptions,
      name: 'albumsConnection',
      host: 'album_db_host',
      models: [Album],
    }),
  ],
})
export class AppModule {}
```

> warning **Perhatian** Jika Anda tidak menetapkan `name` untuk sebuah koneksi, namanya akan diatur menjadi `default`. Harap perhatikan bahwa Anda tidak boleh memiliki beberapa koneksi tanpa nama, atau dengan nama yang sama, karena jika demikian koneksi tersebut akan saling menimpa.

Pada titik ini, Anda memiliki model `User` dan `Album` yang terdaftar dengan koneksinya masing-masing. Dengan pengaturan ini, Anda harus memberi tahu method `SequelizeModule.forFeature()` dan decorator `@InjectModel()` koneksi mana yang harus digunakan. Jika Anda tidak meneruskan nama koneksi apa pun, koneksi `default` akan digunakan.

```typescript
@Module({
  imports: [
    SequelizeModule.forFeature([User]),
    SequelizeModule.forFeature([Album], 'albumsConnection'),
  ],
})
export class AppModule {}
```

Anda juga dapat meng-inject instance `Sequelize` untuk koneksi tertentu:

```typescript
@Injectable()
export class AlbumsService {
  constructor(
    @InjectConnection('albumsConnection')
    private sequelize: Sequelize,
  ) {}
}
```

Dimungkinkan juga untuk meng-inject instance `Sequelize` mana pun ke dalam provider:

```typescript
@Module({
  providers: [
    {
      provide: AlbumsService,
      useFactory: (albumsSequelize: Sequelize) => {
        return new AlbumsService(albumsSequelize);
      },
      inject: [getConnectionToken('albumsConnection')],
    },
  ],
})
export class AlbumsModule {}
```

#### Pengujian

Saat melakukan unit testing pada sebuah aplikasi, kita biasanya ingin menghindari pembuatan koneksi basis data, agar suite pengujian kita tetap independen dan proses eksekusinya secepat mungkin. Namun class kita mungkin bergantung pada model yang diambil dari instance koneksi. Bagaimana cara menanganinya? Solusinya adalah dengan membuat model mock. Untuk mencapainya, kita menyiapkan [custom provider](/fundamentals/custom-providers). Setiap model yang terdaftar secara otomatis direpresentasikan oleh token `<ModelName>Model`, di mana `ModelName` adalah nama class model Anda.

Package `@nestjs/sequelize` mengekspos fungsi `getModelToken()` yang mengembalikan token yang telah disiapkan berdasarkan model yang diberikan.

```typescript
@Module({
  providers: [
    UsersService,
    {
      provide: getModelToken(User),
      useValue: mockModel,
    },
  ],
})
export class UsersModule {}
```

Sekarang `mockModel` pengganti akan digunakan sebagai `UserModel`. Kapan pun class mana pun meminta `UserModel` menggunakan decorator `@InjectModel()`, Nest akan menggunakan objek `mockModel` yang telah terdaftar.

#### Konfigurasi async

Anda mungkin ingin meneruskan opsi `SequelizeModule` secara asynchronous alih-alih secara statis. Dalam kasus ini, gunakan method `forRootAsync()`, yang menyediakan beberapa cara untuk menangani konfigurasi async.

Salah satu pendekatannya adalah menggunakan fungsi factory:

```typescript
SequelizeModule.forRootAsync({
  useFactory: () => ({
    dialect: 'mysql',
    host: 'localhost',
    port: 3306,
    username: 'root',
    password: 'root',
    database: 'test',
    models: [],
  }),
});
```

Factory kita berperilaku seperti [provider asynchronous](https://docs.nestjs.com/fundamentals/async-providers) lainnya (misalnya, dapat berupa `async` dan mampu meng-inject dependensi melalui `inject`).

```typescript
SequelizeModule.forRootAsync({
  imports: [ConfigModule],
  useFactory: (configService: ConfigService) => ({
    dialect: 'mysql',
    host: configService.get('HOST'),
    port: +configService.get('PORT'),
    username: configService.get('USERNAME'),
    password: configService.get('PASSWORD'),
    database: configService.get('DATABASE'),
    models: [],
  }),
  inject: [ConfigService],
});
```

Sebagai alternatif, Anda dapat menggunakan sintaksis `useClass`:

```typescript
SequelizeModule.forRootAsync({
  useClass: SequelizeConfigService,
});
```

Konstruksi di atas akan membuat instance `SequelizeConfigService` di dalam `SequelizeModule` dan menggunakannya untuk menyediakan objek opsi dengan memanggil `createSequelizeOptions()`. Perhatikan bahwa ini berarti `SequelizeConfigService` harus mengimplementasikan interface `SequelizeOptionsFactory`, seperti yang ditunjukkan di bawah ini:

```typescript
@Injectable()
class SequelizeConfigService implements SequelizeOptionsFactory {
  createSequelizeOptions(): SequelizeModuleOptions {
    return {
      dialect: 'mysql',
      host: 'localhost',
      port: 3306,
      username: 'root',
      password: 'root',
      database: 'test',
      models: [],
    };
  }
}
```

Untuk mencegah pembuatan `SequelizeConfigService` di dalam `SequelizeModule` dan menggunakan provider yang diimpor dari module lain, Anda dapat menggunakan sintaksis `useExisting`.

```typescript
SequelizeModule.forRootAsync({
  imports: [ConfigModule],
  useExisting: ConfigService,
});
```

Konstruksi ini bekerja sama dengan `useClass` dengan satu perbedaan penting - `SequelizeModule` akan mencari di antara module yang diimpor untuk menggunakan kembali `ConfigService` yang sudah ada alih-alih membuat instance baru.

#### Observabilitas

[NestJS Observe](https://www.observe.nestjs.com/?ref=docs-sequelize 'NestJS Observe'), platform observabilitas resmi kami, merekam query Sequelize tanpa perlu konfigurasi. Pada PostgreSQL dan MySQL, SDK melakukan instrumentasi pada driver di bawahnya (`pg` atau `mysql2`), sehingga setiap pernyataan menjadi span di bawah method provider yang menjalankannya, dengan nilainya dihapus, dan request yang lambat menunjukkan query mana yang sedang ditunggunya. Dialek MariaDB, SQLite, dan SQL Server berjalan pada driver yang belum diinstrumentasi (`mariadb`, `sqlite3`, dan `tedious`). Lihat [Database queries and outbound HTTP](/observability/sdk#query-basis-data-dan-http-keluar).

<figure><img src="https://www.observe.nestjs.com/docs/telemetry/sql.webp" alt="A query opened in the waterfall" /></figure>

#### Contoh

Contoh yang berfungsi tersedia [di sini](https://github.com/nestjs/nest/tree/master/sample/07-sequelize).
