### Module dinamis

[Bab Modules](/modules) membahas dasar-dasar module Nest dan menyertakan pengantar singkat tentang [module dinamis](/modules#dynamic-module). Bab ini menguraikan topik tersebut lebih lanjut: apa itu module dinamis, cara membangunnya, dan kapan menggunakannya.

#### Pengantar

Sebagian besar contoh kode di bagian **Overview** dokumentasi menggunakan module biasa, atau statis. Module mendefinisikan kelompok komponen, seperti [provider](/providers) dan [controller](/controllers), yang saling bekerja sama sebagai bagian modular dari aplikasi. Module menyediakan konteks eksekusi, atau scope, untuk komponen-komponen ini. Misalnya, provider yang didefinisikan dalam suatu module dapat dilihat oleh anggota lain di dalam module tersebut tanpa perlu diekspor. Ketika sebuah provider perlu terlihat di luar module, provider tersebut terlebih dahulu diekspor dari module host-nya, lalu diimpor ke module konsumennya.

Perhatikan contoh yang sudah akrab. Pertama, `UsersModule` menyediakan dan mengekspor `UsersService`. `UsersModule` adalah module **host** untuk `UsersService`.

```typescript
import { Module } from '@nestjs/common';
import { UsersService } from './users.service.js';

@Module({
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
```

Selanjutnya, `AuthModule` mengimpor `UsersModule`, yang membuat provider yang diekspor oleh `UsersModule` tersedia di dalam `AuthModule`:

```typescript
import { Module } from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { UsersModule } from '../users/users.module.js';

@Module({
  imports: [UsersModule],
  providers: [AuthService],
  exports: [AuthService],
})
export class AuthModule {}
```

Konstruksi ini memungkinkan kita menginjeksi `UsersService` ke dalam, misalnya, `AuthService` yang berada di `AuthModule`:

```typescript
import { Injectable } from '@nestjs/common';
import { UsersService } from '../users/users.service.js';

@Injectable()
export class AuthService {
  constructor(private readonly usersService: UsersService) {}
  /*
    Implementation that makes use of this.usersService
  */
}
```

Kita akan menyebut ini sebagai pengikatan module **statis**. Semua informasi yang dibutuhkan Nest untuk menghubungkan module-module tersebut dideklarasikan pada module host dan module konsumen. Nest membuat `UsersService` tersedia di dalam `AuthModule` dengan cara:

1. Menginstansiasi `UsersModule`, termasuk mengimpor secara transitif module-module yang dikonsumsi oleh `UsersModule` itu sendiri, dan menyelesaikan setiap dependensi secara transitif (lihat [Custom providers](/fundamentals/custom-providers)).
2. Menginstansiasi `AuthModule`, dan membuat provider yang diekspor oleh `UsersModule` tersedia bagi komponen di dalam `AuthModule` (seolah-olah telah dideklarasikan di `AuthModule`).
3. Menginjeksi instance `UsersService` ke dalam `AuthService`.

#### Kasus penggunaan module dinamis

Dengan pengikatan module statis, module konsumen tidak memiliki cara untuk **memengaruhi** bagaimana provider dari module host dikonfigurasi. Hal ini penting bagi module serbaguna yang perlu berperilaku berbeda untuk setiap konsumen, seperti "plugin" yang memerlukan konfigurasi tertentu sebelum dapat digunakan.

Sebagai contoh, perhatikan sebuah module yang menghasilkan pengenal publik bagi entity Anda. Pengenal yang diawali dengan awalan tipe, seperti `usr_` untuk pengguna dan `ord_` untuk pesanan, langsung memberi tahu jenis entity yang dirujuknya. Logika pembuatannya sama untuk setiap entity, dan hanya awalannya yang berbeda. Dengan pengikatan statis, `IdGeneratorModule` hanya dapat menyediakan satu generator yang dikonfigurasi dengan satu cara untuk setiap module yang mengimpornya. Sebaliknya, yang kita butuhkan adalah `UsersModule` dan `OrdersModule` masing-masing mengimpor module tersebut dengan awalannya sendiri.

Di sinilah **module dinamis** berperan. Module dinamis menyediakan API untuk mengimpor satu module ke module lain serta menyesuaikan property dan perilaku module tersebut pada saat diimpor.

<app-banner-observe></app-banner-observe>

#### Contoh module dinamis

Sangat membantu jika kita memulai dari bagaimana module tersebut terlihat dari sudut pandang module konsumen, lalu menelusurinya mundur. Impor statis tidak menyisakan ruang untuk meneruskan awalan:

```typescript
import { Module } from '@nestjs/common';
import { IdGeneratorModule } from '../id-generator/id-generator.module.js';
import { UsersService } from './users.service.js';

@Module({
  imports: [IdGeneratorModule],
  providers: [UsersService],
})
export class UsersModule {}
```

Sebaliknya, impor dinamis meneruskan objek opsi. Bandingkan array `imports` pada kedua contoh berikut:

```typescript
import { Module } from '@nestjs/common';
import { IdGeneratorModule } from '../id-generator/id-generator.module.js';
import { UsersService } from './users.service.js';

@Module({
  imports: [IdGeneratorModule.register({ prefix: 'usr' })],
  providers: [UsersService],
})
export class UsersModule {}
```

Mari kita lihat bagian-bagian penting dari contoh dinamis ini:

1. `IdGeneratorModule` adalah class biasa, sehingga harus memiliki **static method** bernama `register()`. Method ini bersifat statis karena dipanggil pada class, bukan pada **instance** dari class tersebut. Nama method boleh apa saja, tetapi menurut konvensi biasanya dinamai `register()`, `forRoot()`, atau `forFeature()` (lihat [Community guidelines](#panduan-komunitas)).
2. Kita mendefinisikan method `register()` sendiri, sehingga dapat menerima argumen apa pun yang kita inginkan. Biasanya, seperti di sini, method ini menerima objek opsi.
3. Nilai yang dikembalikan oleh `register()` muncul di dalam array `imports`, berdampingan dengan class module, sehingga nilai tersebut harus berupa sesuatu yang dapat diperlakukan Nest sebagai module.

Sebenarnya, `register()` mengembalikan sebuah `DynamicModule`. Module dinamis adalah module yang dibuat saat runtime. Ia memiliki property yang persis sama dengan metadata module statis, ditambah satu property tambahan bernama `module`. Berikut contoh deklarasi module statis sebagai perbandingan:

```typescript
@Module({
  imports: [DogsModule],
  controllers: [CatsController],
  providers: [CatsService],
  exports: [CatsService],
})
```

Module dinamis adalah objek dengan property yang sama, ditambah property `module` yang merujuk ke class module itu sendiri.

> info **Petunjuk** Untuk module dinamis, semua property pada objek opsi module bersifat opsional **kecuali** `module`.

Oleh karena itu, tugas dari static method `register()` adalah mengembalikan objek yang mengimplementasikan interface `DynamicModule`. Memanggilnya akan menyediakan sebuah module ke dalam array `imports`, sama seperti mencantumkan class module pada kasus statis. Perbedaannya adalah property module ditentukan secara terprogram alih-alih ditetapkan di dalam decorator `@Module()`.

Dua detail lagi melengkapi gambaran ini:

1. Array `imports` pada decorator `@Module()` tidak hanya menerima class module (misalnya, `imports: [UsersModule]`), tetapi juga module dinamis yang dikembalikan oleh static method (misalnya, `imports: [IdGeneratorModule.register(...)]`).
2. Module dinamis sendiri dapat mengimpor module lain. Jika ia bergantung pada provider dari module lain, cantumkan module tersebut di dalam property opsional `imports`, persis seperti yang Anda lakukan pada decorator `@Module()` di module statis.

Dengan mengingat hal ini, berikut versi pertama dari `IdGeneratorModule` dinamis:

```typescript
import { DynamicModule, Module } from '@nestjs/common';
import { IdGenerator } from './id-generator.js';

@Module({})
export class IdGeneratorModule {
  static register(): DynamicModule {
    return {
      module: IdGeneratorModule,
      providers: [IdGenerator],
      exports: [IdGenerator],
    };
  }
}
```

Memanggil `IdGeneratorModule.register()` mengembalikan objek `DynamicModule` yang property-nya pada dasarnya sama dengan yang selama ini kita berikan sebagai metadata melalui decorator `@Module()`.

> info **Petunjuk** Impor `DynamicModule` dari `@nestjs/common`.

Namun, module ini belum dapat dikonfigurasi. Mari kita tangani hal tersebut berikutnya.

#### Konfigurasi module

Module konsumen meneruskan opsi ke `register()`, seperti yang ditunjukkan di atas. Pertanyaannya adalah bagaimana cara mengirimkannya ke komponen yang membutuhkannya. `IdGeneratorModule` menghosting dan mengekspor layanan injectable, `IdGenerator`, dan `IdGenerator`-lah yang membutuhkan awalan tersebut. Untuk saat ini, layanan tersebut melakukan hard-code terhadap awalan:

```typescript
import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';

@Injectable()
export class IdGenerator {
  generate(): string {
    const options = { prefix: 'usr' };
    return `${options.prefix}_${randomUUID()}`;
  }
}
```

Tugas kita yang tersisa adalah meneruskan objek `options` dari method `register()` ke `IdGenerator`, dan kita akan menggunakan _dependency injection_ untuk melakukannya. Inilah poin utamanya: `IdGeneratorModule` menyediakan `IdGenerator`, dan `IdGenerator` bergantung pada objek `options` yang hanya diberikan saat runtime. Jadi, saat runtime, pertama-tama kita mengikat objek `options` ke IoC container Nest, lalu membiarkan Nest menginjeksikannya ke dalam `IdGenerator`. Sebagaimana dijelaskan dalam bab **Custom providers**, provider dapat [berupa nilai apa pun](/fundamentals/custom-providers#non-service-based-providers), tidak hanya layanan, sehingga objek `options` biasa juga dapat digunakan.

Pertama, deskripsikan opsi dengan sebuah interface, dan definisikan injection token untuknya. Token yang didefinisikan sebagai konstanta (atau `Symbol`) di dalam berkas terpisah dapat diimpor di mana pun diperlukan:

```typescript
@@filename(id-generator.interfaces)
export interface IdGeneratorModuleOptions {
  prefix: string;
}

export const ID_GENERATOR_OPTIONS = 'ID_GENERATOR_OPTIONS';
```

Selanjutnya, ikat objek opsi ke IoC container di dalam static method `register()`. Kita sedang membangun module secara dinamis, dan salah satu property module adalah daftar provider-nya, sehingga kita mendefinisikan objek opsi sebagai provider. Perhatikan array `providers`:

```typescript
import { DynamicModule, Module } from '@nestjs/common';
import { IdGenerator } from './id-generator.js';
import {
  ID_GENERATOR_OPTIONS,
  IdGeneratorModuleOptions,
} from './id-generator.interfaces.js';

@Module({})
export class IdGeneratorModule {
  static register(options: IdGeneratorModuleOptions): DynamicModule {
    return {
      module: IdGeneratorModule,
      providers: [
        {
          provide: ID_GENERATOR_OPTIONS,
          useValue: options,
        },
        IdGenerator,
      ],
      exports: [IdGenerator],
    };
  }
}
```

Sekarang injeksikan opsi tersebut ke dalam `IdGenerator`. Provider yang didaftarkan dengan token non-class diinjeksikan menggunakan decorator `@Inject()`, seperti yang dijelaskan di [Non-class-based provider tokens](/fundamentals/custom-providers#non-class-based-provider-tokens):

```typescript
import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  ID_GENERATOR_OPTIONS,
  type IdGeneratorModuleOptions,
} from './id-generator.interfaces.js';

@Injectable()
export class IdGenerator {
  constructor(
    @Inject(ID_GENERATOR_OPTIONS)
    private readonly options: IdGeneratorModuleOptions,
  ) {}

  generate(): string {
    return `${this.options.prefix}_${randomUUID()}`;
  }
}
```

Dengan demikian, setiap module konsumen mengonfigurasi generatornya masing-masing:

```typescript
@Module({
  imports: [IdGeneratorModule.register({ prefix: 'usr' })],
  providers: [UsersService],
})
export class UsersModule {}

@Module({
  imports: [IdGeneratorModule.register({ prefix: 'ord' })],
  providers: [OrdersService],
})
export class OrdersModule {}
```

`UsersService` dan `OrdersService` sama-sama menginjeksi `IdGenerator`, tetapi masing-masing menerima instance-nya sendiri yang dikonfigurasi oleh module yang mengimpornya: pengenal pengguna diawali dengan `usr_`, dan pengenal pesanan diawali dengan `ord_`.

Contoh yang berfungsi tersedia di [contoh module dinamis](https://github.com/nestjs/nest/tree/master/sample/25-dynamic-modules) di GitHub.

#### Panduan komunitas

Anda mungkin pernah melihat method seperti `forRoot()`, `register()`, dan `forFeature()` di beberapa package `@nestjs/`, dan bertanya-tanya bagaimana perbedaannya. Tidak ada aturan baku, tetapi package `@nestjs/` mengikuti panduan berikut:

- `register()` mengonfigurasi dynamic module untuk digunakan hanya oleh module pemanggil, seperti yang dilakukan `IdGeneratorModule` kita. Sebagai contoh, dengan `@nestjs/http-client`, `HttpClientModule.register({{ '{' }} baseUrl: 'someUrl' {{ '}' }})` mengonfigurasi HTTP client untuk module pemanggil. Module lain dapat memanggil `HttpClientModule.register({{ '{' }} baseUrl: 'somewhere else' {{ '}' }})` untuk mendapatkan client dengan konfigurasi yang berbeda. Anda dapat melakukan ini di sebanyak mungkin module yang Anda inginkan.
- `forRoot()` mengonfigurasi dynamic module sekali dan menggunakan kembali konfigurasi tersebut di banyak tempat (mungkin tanpa disadari oleh penggunanya). Inilah sebabnya sebuah aplikasi memiliki satu `GraphQLModule.forRoot()`, satu `TypeOrmModule.forRoot()`, dan seterusnya.
- `forFeature()` menggunakan konfigurasi yang disiapkan oleh `forRoot()`, tetapi memodifikasi sebagian di antaranya untuk kebutuhan module pemanggil (misalnya, repository mana yang dapat diakses oleh module, atau konteks yang harus digunakan oleh logger).

Masing-masing biasanya memiliki pasangan asynchronous, yaitu `registerAsync()`, `forRootAsync()`, dan `forFeatureAsync()`, yang artinya sama, tetapi menyelesaikan konfigurasi melalui dependency injection Nest.

#### Identitas dynamic module

Secara default, Nest mengidentifikasi setiap dynamic module berdasarkan referensi objeknya (`moduleIdGeneratorAlgorithm: 'reference'`). Memanggil `IdGeneratorModule.register({{ '{' }} prefix: 'usr' {{ '}' }})` di dua module yang berbeda menghasilkan dua objek dynamic module yang berbeda dan oleh karena itu dua instance module yang terpisah (dan instance provider-nya yang terpisah), bahkan ketika opsi yang diberikan identik.

Untuk berbagi satu instance dynamic module di beberapa module, tetapkan `DynamicModule` yang dikembalikan ke variabel bersama dan impor di mana pun diperlukan, atau impor sekali di sebuah module dan [ekspor kembali](/modules#dynamic-module).

Jika Anda ingin Nest menggabungkan dynamic module yang definisi terserialisasinya cocok, atur `moduleIdGeneratorAlgorithm` ke `'deep-hash'` saat membuat aplikasi (atau microservice, application context, atau testing module):

```typescript
const app = await NestFactory.create(AppModule, {
  moduleIdGeneratorAlgorithm: 'deep-hash',
});
```

Dengan `'deep-hash'`, Nest melakukan serialisasi dan hash pada setiap definisi dynamic module, sehingga pemanggilan terpisah yang definisinya terserialisasi secara identik berbagi satu instance module. Melakukan serialisasi objek besar yang dilampirkan ke dynamic module menambah overhead startup, dan definisi yang tidak dapat diserialisasi akan kembali ke identitas referensi.

> info **Petunjuk** Dalam [testing](/fundamentals/testing), `Test.createTestingModule()` menerima opsi yang sama sebagai argumen keduanya (`Test.createTestingModule(metadata, {{ '{' }} moduleIdGeneratorAlgorithm: 'deep-hash' {{ '}' }})`). Perhatikan bahwa `overrideModule()` tetap mencocokkan dynamic module berdasarkan referensi objek terlepas dari pengaturan ini.

#### Builder module yang dapat dikonfigurasi

Membuat dynamic module yang sangat dapat dikonfigurasi secara manual sekaligus mengekspos method asynchronous (`registerAsync()`, `forRootAsync()`, dll.) itu rumit, terutama bagi pemula. Untuk menyederhanakan ini, Nest menyediakan class `ConfigurableModuleBuilder`, yang membangun "cetak biru" module dalam beberapa baris kode.

Sebagai contoh, mari kita ubah `IdGeneratorModule` di atas agar menggunakan `ConfigurableModuleBuilder`. Ini mempertahankan interface `IdGeneratorModuleOptions`, tetapi builder menghasilkan token injeksi, sehingga konstanta `ID_GENERATOR_OPTIONS` tidak lagi diperlukan.

Buat file baru di samping `id-generator.module.ts`, bernama `id-generator.module-definition.ts`, dan gunakan `ConfigurableModuleBuilder` untuk membangun definisi `IdGeneratorModule`:

```typescript
@@filename(id-generator.module-definition)
import { ConfigurableModuleBuilder } from '@nestjs/common';
import type { IdGeneratorModuleOptions } from './id-generator.interfaces.js';

export const { ConfigurableModuleClass, MODULE_OPTIONS_TOKEN } =
  new ConfigurableModuleBuilder<IdGeneratorModuleOptions>().build();
@@switch
import { ConfigurableModuleBuilder } from '@nestjs/common';

export const { ConfigurableModuleClass, MODULE_OPTIONS_TOKEN } =
  new ConfigurableModuleBuilder().build();
```

Selanjutnya, ubah `id-generator.module.ts` untuk memperluas `ConfigurableModuleClass` yang dihasilkan:

```typescript
import { Module } from '@nestjs/common';
import { IdGenerator } from './id-generator.js';
import { ConfigurableModuleClass } from './id-generator.module-definition.js';

@Module({
  providers: [IdGenerator],
  exports: [IdGenerator],
})
export class IdGeneratorModule extends ConfigurableModuleClass {}
```

Seperti halnya dynamic module lainnya, metadata yang dikembalikan oleh method yang dihasilkan memperluas metadata di dalam decorator `@Module()`, sehingga `IdGenerator` disediakan dan diekspor bersama provider opsi yang dihasilkan.

Terakhir, perbarui `IdGenerator` untuk menyuntikkan provider opsi yang dihasilkan alih-alih token `ID_GENERATOR_OPTIONS`:

```typescript
import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { IdGeneratorModuleOptions } from './id-generator.interfaces.js';
import { MODULE_OPTIONS_TOKEN } from './id-generator.module-definition.js';

@Injectable()
export class IdGenerator {
  constructor(
    @Inject(MODULE_OPTIONS_TOKEN)
    private readonly options: IdGeneratorModuleOptions,
  ) {}

  generate(): string {
    return `${this.options.prefix}_${randomUUID()}`;
  }
}
```

Memperluas `ConfigurableModuleClass` memberi `IdGeneratorModule` tidak hanya method `register()` (seperti pada implementasi manual), tetapi juga `registerAsync()`, yang memungkinkan pengguna mengonfigurasi module secara async. Sebagai contoh, factory berikut membaca prefix dengan `ConfigService` dari [`@nestjs/config`](/application/configuration):

```typescript
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { IdGeneratorModule } from '../id-generator/id-generator.module.js';
import { UsersService } from './users.service.js';

@Module({
  imports: [
    IdGeneratorModule.registerAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) => ({
        prefix: configService.getOrThrow<string>('USER_ID_PREFIX'),
      }),
      inject: [ConfigService],
    }),
  ],
  providers: [UsersService],
})
export class UsersModule {}
```

Method `registerAsync()` menerima sebuah objek dengan property berikut:

```typescript
{
  /**
   * Modules whose exported providers the factory, class, or existing
   * provider depends on.
   */
  imports?: ModuleMetadata['imports'];
  /**
   * Function returning options (or a Promise resolving to options) to configure the
   * module.
   */
  useFactory?: (...args: any[]) => Promise<ModuleOptions> | ModuleOptions;
  /**
   * Dependencies that a Factory may inject.
   */
  inject?: FactoryProvider['inject'];
  /**
   * Injection token resolving to a class that will be instantiated as a provider.
   * The class must implement the corresponding interface.
   */
  useClass?: Type<
    ConfigurableModuleOptionsFactory<ModuleOptions, FactoryClassMethodKey>
  >;
  /**
   * Injection token resolving to an existing provider. The provider must implement
   * the corresponding interface.
   */
  useExisting?: Type<
    ConfigurableModuleOptionsFactory<ModuleOptions, FactoryClassMethodKey>
  >;
  /**
   * List of parent module's providers that will be filtered to only provide necessary
   * providers for the 'inject' array.
   */
  provideInjectionTokensFrom?: Provider[];
}
```

Mari kita bahas property-property ini satu per satu:

- `imports` - module yang diimpor ke dalam dynamic module, sehingga factory, class, atau provider yang ada dapat menyuntikkan provider yang diekspornya. Contoh di atas mengimpor `ConfigModule` untuk menyuntikkan `ConfigService`.
- `useFactory` - fungsi yang mengembalikan objek opsi. Ini dapat bersifat sinkron maupun async. Untuk menyuntikkan dependensi ke dalam fungsi factory, gunakan property `inject`. Contoh di atas menggunakan varian ini.
- `inject` - array dependensi untuk disuntikkan ke dalam fungsi factory. Urutan dependensi harus cocok dengan urutan parameter fungsi factory.
- `useClass` - class yang akan diinstansiasi sebagai provider. Class tersebut harus mengimplementasikan interface yang sesuai, yang secara default berarti menyediakan method `create()` yang mengembalikan objek opsi. Lihat [Class factory opsi kustom](#class-factory-opsi-kustom) di bawah.
- `useExisting` - varian dari `useClass` yang menggunakan kembali provider yang sudah ada alih-alih menginstruksikan Nest untuk membuat instance baru dari class tersebut. Provider harus mengimplementasikan interface yang sama seperti class `useClass` (dan karena itu harus menyediakan method `create()`, kecuali Anda mengubah nama method, seperti yang dijelaskan dalam [Class factory opsi kustom](#class-factory-opsi-kustom) di bawah).
- `provideInjectionTokensFrom` - digunakan bersama dengan `useFactory` (atau `useExisting`) dan `inject`: daftar provider tempat Nest mengambil yang tercantum di `inject` dan mendaftarkannya di dynamic module. Ini berguna ketika sebuah module meneruskan opsinya sendiri ke module bersarang yang dikonfigurasinya secara async.

Selalu pilih tepat satu dari `useFactory`, `useClass`, dan `useExisting`, karena ketiganya saling eksklusif.

#### Kunci method kustom

Secara default, `ConfigurableModuleClass` menyediakan method `register()` dan pasangan `registerAsync()`-nya. Untuk menggunakan nama method yang berbeda, gunakan method `ConfigurableModuleBuilder#setClassMethodName`. Sebagai contoh, jika module Anda dimaksudkan untuk dikonfigurasi sekali untuk seluruh aplikasi, [panduan komunitas](#panduan-komunitas) menyarankan `forRoot()`:

```typescript
@@filename(id-generator.module-definition)
export const { ConfigurableModuleClass, MODULE_OPTIONS_TOKEN } =
  new ConfigurableModuleBuilder<IdGeneratorModuleOptions>()
    .setClassMethodName('forRoot')
    .build();
@@switch
export const { ConfigurableModuleClass, MODULE_OPTIONS_TOKEN } =
  new ConfigurableModuleBuilder().setClassMethodName('forRoot').build();
```

Ini menginstruksikan `ConfigurableModuleBuilder` untuk menghasilkan class yang mengekspos `forRoot()` dan `forRootAsync()` sebagai gantinya:

```typescript
@Module({
  imports: [
    IdGeneratorModule.forRoot({ prefix: 'id' }), // <-- note "forRoot" instead of "register"
    // or alternatively:
    // IdGeneratorModule.forRootAsync({
    //   useFactory: () => ({ prefix: 'id' }),
    //   inject: [...any extra dependencies...],
    // }),
  ],
})
export class AppModule {}
```

#### Class factory opsi kustom

Karena method `registerAsync()` (atau `forRootAsync()`, atau nama lainnya, bergantung pada konfigurasi) memungkinkan pengguna meneruskan definisi provider yang menghasilkan opsi module, pengguna juga dapat menyediakan class yang membangun objek opsi:

```typescript
@Module({
  imports: [
    IdGeneratorModule.registerAsync({
      useClass: IdGeneratorConfigService,
    }),
  ],
})
export class UsersModule {}
```

Secara default, class ini harus menyediakan method `create()` yang mengembalikan opsi module. Interface `ConfigurableModuleOptionsFactory`, yang diekspor dari `@nestjs/common`, mendeskripsikan kontrak ini:

```typescript
import { ConfigurableModuleOptionsFactory, Injectable } from '@nestjs/common';
import type { IdGeneratorModuleOptions } from '../id-generator/id-generator.interfaces.js';

@Injectable()
export class IdGeneratorConfigService
  implements ConfigurableModuleOptionsFactory<IdGeneratorModuleOptions, 'create'>
{
  create(): IdGeneratorModuleOptions {
    return { prefix: 'usr' };
  }
}
```

Jika library Anda mengikuti konvensi penamaan yang berbeda, instruksikan `ConfigurableModuleBuilder` untuk mengharapkan method yang berbeda, misalnya `createIdGeneratorOptions`, dengan method `ConfigurableModuleBuilder#setFactoryMethodName`:

```typescript
@@filename(id-generator.module-definition)
export const { ConfigurableModuleClass, MODULE_OPTIONS_TOKEN } =
  new ConfigurableModuleBuilder<IdGeneratorModuleOptions>()
    .setFactoryMethodName('createIdGeneratorOptions')
    .build();
@@switch
export const { ConfigurableModuleClass, MODULE_OPTIONS_TOKEN } =
  new ConfigurableModuleBuilder()
    .setFactoryMethodName('createIdGeneratorOptions')
    .build();
```

Sekarang class `IdGeneratorConfigService` harus mengekspos method `createIdGeneratorOptions()` alih-alih `create()`:

```typescript
@Module({
  imports: [
    IdGeneratorModule.registerAsync({
      useClass: IdGeneratorConfigService, // <-- this class must provide the "createIdGeneratorOptions" method
    }),
  ],
})
export class UsersModule {}
```

#### Opsi tambahan

Dalam beberapa kasus, sebuah module memerlukan opsi tambahan yang menentukan cara kerjanya, tetapi tidak boleh disertakan dalam provider `MODULE_OPTIONS_TOKEN`, karena tidak relevan dengan provider yang terdaftar di dalam module. Contoh yang baik adalah flag `isGlobal`: `IdGenerator` tidak perlu tahu apakah module host-nya terdaftar sebagai global module.

Untuk opsi seperti itu, gunakan method `ConfigurableModuleBuilder#setExtras`:

```typescript
export const { ConfigurableModuleClass, MODULE_OPTIONS_TOKEN } =
  new ConfigurableModuleBuilder<IdGeneratorModuleOptions>()
    .setExtras(
      {
        isGlobal: false,
      },
      (definition, extras) => ({
        ...definition,
        global: extras.isGlobal,
      }),
    )
    .build();
```

Argumen pertama yang diteruskan ke method `setExtras` adalah objek dengan nilai default dari property tambahan. Argumen kedua adalah fungsi yang menerima definisi module yang dibuat otomatis (dengan `providers`, `exports`, dll.) dan objek `extras`, yang menyimpan property tambahan (baik yang ditentukan oleh pengguna maupun nilai default). Fungsi ini mengembalikan definisi module yang telah dimodifikasi. Dalam contoh ini, property `extras.isGlobal` ditetapkan ke property `global` pada definisi module, yang menentukan apakah module tersebut bersifat global (lihat [Dynamic module](/modules#dynamic-module) di bab Modules).

Sekarang, saat mengimpor module ini, pengguna dapat meneruskan flag `isGlobal` tambahan. Sebagai contoh, aplikasi yang menggunakan satu prefix untuk semua identifier-nya dapat mendaftarkan module sekali secara global:

```typescript
@Module({
  imports: [
    IdGeneratorModule.register({
      isGlobal: true,
      prefix: 'id',
    }),
  ],
})
export class AppModule {}
```

Namun, karena `isGlobal` dideklarasikan sebagai property tambahan, ini bukan bagian dari objek opsi yang disediakan oleh `MODULE_OPTIONS_TOKEN`:

```typescript
@Injectable()
export class IdGenerator {
  constructor(
    @Inject(MODULE_OPTIONS_TOKEN)
    private readonly options: IdGeneratorModuleOptions,
  ) {
    // "options" object will not have the "isGlobal" property
    // ...
  }
}
```

#### Memperluas method yang dibuat otomatis

Method statis yang dibuat otomatis (`register()`, `registerAsync()`, dll.) dapat diperluas jika diperlukan, sebagai berikut:

```typescript
import { DynamicModule, Module } from '@nestjs/common';
import { IdGenerator } from './id-generator.js';
import {
  ASYNC_OPTIONS_TYPE,
  ConfigurableModuleClass,
  OPTIONS_TYPE,
} from './id-generator.module-definition.js';

@Module({
  providers: [IdGenerator],
  exports: [IdGenerator],
})
export class IdGeneratorModule extends ConfigurableModuleClass {
  static register(options: typeof OPTIONS_TYPE): DynamicModule {
    return {
      // your custom logic here
      ...super.register(options),
    };
  }

  static registerAsync(options: typeof ASYNC_OPTIONS_TYPE): DynamicModule {
    return {
      // your custom logic here
      ...super.registerAsync(options),
    };
  }
}
```

Perhatikan tipe `OPTIONS_TYPE` dan `ASYNC_OPTIONS_TYPE`, yang harus diekspor dari file definisi module:

```typescript
export const {
  ConfigurableModuleClass,
  MODULE_OPTIONS_TOKEN,
  OPTIONS_TYPE,
  ASYNC_OPTIONS_TYPE,
} = new ConfigurableModuleBuilder<IdGeneratorModuleOptions>().build();
```
