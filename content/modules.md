### Module

Module adalah class yang diberi anotasi dengan decorator `@Module()`. Decorator tersebut menyediakan metadata yang digunakan **Nest** untuk mengatur dan mengelola struktur aplikasi.

<figure><img class="illustrative-image" src="/assets/Modules_1.png" /></figure>

Setiap aplikasi Nest memiliki setidaknya satu module, yaitu **root module**. Ini adalah titik awal dari mana Nest membangun **application graph**, struktur internal yang digunakan Nest untuk menyelesaikan hubungan dan dependensi antara module dan provider. Aplikasi yang sangat kecil mungkin hanya memiliki satu root module, tetapi sebagian besar aplikasi memiliki beberapa module, yang masing-masing mengenkapsulasi sekumpulan **kapabilitas** yang saling terkait erat. Module adalah cara yang **direkomendasikan** untuk mengatur komponen Anda.

Decorator `@Module()` menerima satu objek dengan property yang mendeskripsikan module tersebut:

|               |                                                                                                                                                                                                          |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `providers`   | provider yang akan diinstansiasi oleh injector Nest dan yang dapat dibagikan setidaknya di seluruh module ini                                                                                            |
| `controllers` | sekumpulan controller yang didefinisikan dalam module ini yang harus diinstansiasi                                                                                                                       |
| `imports`     | daftar module yang diimpor yang mengekspor provider yang diperlukan dalam module ini                                                                                                                     |
| `exports`     | subset dari `providers` yang disediakan oleh module ini dan harus tersedia bagi module lain yang mengimpornya. Anda dapat menggunakan provider itu sendiri atau token-nya (nilai `provide`)              |

Secara default, module **mengenkapsulasi** provider-nya: Anda hanya dapat menyuntikkan provider yang merupakan bagian dari module saat ini atau yang diekspor secara eksplisit oleh module yang diimpor. Provider yang diekspor oleh suatu module membentuk antarmuka publiknya, atau API.

#### Root module dari metadata

Aplikasi kecil dapat melewati pembuatan class root module dan meneruskan metadata-nya langsung ke `NestFactory.create()`:

```typescript
@@filename(main)
import { NestFactory } from '@nestjs/core';
import { CatsController } from './cats/cats.controller.js';
import { CatsService } from './cats/cats.service.js';

const app = await NestFactory.create({
  controllers: [CatsController],
  providers: [CatsService],
});
await app.listen(process.env.PORT ?? 3000);
```

Nest menerapkan `@Module()` pada class yang dibuatnya, bernama `AppModule`, sehingga objek tersebut menerima property yang sama seperti decorator-nya, termasuk `imports`, dan property yang tidak dikenal akan gagal saat startup dengan cara yang sama. `NestFactory.createApplicationContext()` dan `NestFactory.createMicroservice()` juga menerimanya.

Tulis class tersebut sendiri ketika root module membutuhkan [middleware](/middleware) (method `configure()`-nya) atau [lifecycle hook](/fundamentals/lifecycle-events) sendiri, ketika Anda ingin merujuknya, seperti pada `app.select(AppModule)`, atau ketika `nest generate` harus mendaftarkan apa yang dibuatnya di dalamnya.

#### Feature module

Dalam contoh kita, `CatsController` dan `CatsService` saling terkait erat dan melayani domain aplikasi yang sama, sehingga masuk akal untuk mengelompokkannya ke dalam feature module. Feature module mengatur kode untuk fitur tertentu, yang menjaga batasan tetap jelas. Hal ini menjadi semakin penting seiring berkembangnya aplikasi atau tim, dan sejalan dengan prinsip [SOLID](https://en.wikipedia.org/wiki/SOLID).

Selanjutnya, kita akan membuat `CatsModule` yang mengelompokkan controller dan service tersebut:

```typescript
@@filename(cats/cats.module)
import { Module } from '@nestjs/common';
import { CatsController } from './cats.controller.js';
import { CatsService } from './cats.service.js';

@Module({
  controllers: [CatsController],
  providers: [CatsService],
})
export class CatsModule {}
```

> info **Petunjuk** Untuk membuat module dengan CLI, jalankan `$ nest g module cats`.

Di atas, kita mendefinisikan `CatsModule` di file `cats.module.ts` dan memindahkan segala sesuatu yang terkait dengannya ke dalam direktori `cats`. Langkah terakhir adalah mengimpor module ini ke dalam root module (`AppModule`, yang didefinisikan di file `app.module.ts`):

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { CatsModule } from './cats/cats.module.js';

@Module({
  imports: [CatsModule],
})
export class AppModule {}
```

Struktur direktori sekarang terlihat seperti ini:

<div class="file-tree">
  <div class="item">src</div>
  <div class="children">
    <div class="item">cats</div>
    <div class="children">
      <div class="item">dto</div>
      <div class="children">
        <div class="item">create-cat.dto.ts</div>
      </div>
      <div class="item">interfaces</div>
      <div class="children">
        <div class="item">cat.interface.ts</div>
      </div>
      <div class="item">cats.controller.ts</div>
      <div class="item">cats.module.ts</div>
      <div class="item">cats.service.ts</div>
    </div>
    <div class="item">app.module.ts</div>
    <div class="item">main.ts</div>
  </div>
</div>

#### Shared module

Di Nest, module bersifat **singleton** secara default, sehingga Anda dapat berbagi instance yang sama dari provider mana pun di antara beberapa module.

<figure><img class="illustrative-image" src="/assets/Shared_Module_1.png" /></figure>

Setiap module secara otomatis adalah **shared module**: setelah dibuat, module tersebut dapat digunakan kembali oleh module lain mana pun. Misalkan Anda ingin berbagi instance `CatsService` di antara beberapa module lainnya. Untuk melakukannya, **ekspor** terlebih dahulu provider `CatsService` dengan menambahkannya ke array `exports` milik module:

```typescript
@@filename(cats.module)
import { Module } from '@nestjs/common';
import { CatsController } from './cats.controller.js';
import { CatsService } from './cats.service.js';

@Module({
  controllers: [CatsController],
  providers: [CatsService],
  exports: [CatsService],
})
export class CatsModule {}
```

Module mana pun yang mengimpor `CatsModule` kini memiliki akses ke `CatsService` dan berbagi instance yang sama dengan setiap module lain yang mengimpornya.

Mendaftarkan `CatsService` secara langsung di setiap module yang membutuhkannya juga akan berfungsi, tetapi setiap module kemudian akan mendapatkan instance service yang terpisah. Beberapa instance meningkatkan penggunaan memori dan dapat menyebabkan perilaku yang tidak terduga, seperti state yang tidak konsisten jika service menyimpan state internal.

Mengenkapsulasi `CatsService` dalam module seperti `CatsModule` dan mengekspornya memastikan bahwa setiap module yang mengimpor `CatsModule` menggunakan kembali instance yang sama. Hal ini mengurangi konsumsi memori dan membuat perilaku lebih dapat diprediksi, karena state dan sumber daya bersama dikelola di satu tempat. Berbagi service secara efisien di seluruh aplikasi adalah salah satu manfaat utama modularitas dan dependency injection.

<app-banner-observe></app-banner-observe>

#### Ekspor ulang module

Seperti yang ditunjukkan di atas, module dapat mengekspor provider internalnya. Module juga dapat mengekspor ulang module yang diimpornya. Pada contoh di bawah ini, `CommonModule` diimpor ke dalam **dan** diekspor dari `CoreModule`, sehingga membuatnya tersedia bagi module mana pun yang mengimpor `CoreModule`.

```typescript
@Module({
  imports: [CommonModule],
  exports: [CommonModule],
})
export class CoreModule {}
```

#### Dependency injection

Class module juga dapat **menyuntikkan** provider (misalnya, untuk keperluan konfigurasi):

```typescript
@@filename(cats.module)
import { Module } from '@nestjs/common';
import { CatsController } from './cats.controller.js';
import { CatsService } from './cats.service.js';

@Module({
  controllers: [CatsController],
  providers: [CatsService],
})
export class CatsModule {
  constructor(private catsService: CatsService) {}
}
@@switch
import { Module, Dependencies } from '@nestjs/common';
import { CatsController } from './cats.controller.js';
import { CatsService } from './cats.service.js';

@Module({
  controllers: [CatsController],
  providers: [CatsService],
})
@Dependencies(CatsService)
export class CatsModule {
  constructor(catsService) {
    this.catsService = catsService;
  }
}
```

Namun, class module itu sendiri tidak dapat disuntikkan sebagai provider karena [circular dependency](/fundamentals/circular-dependency).

#### Global module

Mengimpor sekumpulan module yang sama di mana-mana bisa menjadi membosankan. Di [Angular](https://angular.dev), `providers` didaftarkan dalam cakupan global dan, setelah didefinisikan, tersedia di mana-mana. Sebaliknya, Nest mengenkapsulasi provider di dalam cakupan module: Anda tidak dapat menggunakan provider milik suatu module di tempat lain tanpa mengimpor module yang mengenkapsulasinya terlebih dahulu.

Untuk membuat sekumpulan provider tersedia di mana-mana secara langsung (misalnya, helper atau koneksi database), jadikan module tersebut **global** dengan decorator `@Global()`:

```typescript
import { Module, Global } from '@nestjs/common';
import { CatsController } from './cats.controller.js';
import { CatsService } from './cats.service.js';

@Global()
@Module({
  controllers: [CatsController],
  providers: [CatsService],
  exports: [CatsService],
})
export class CatsModule {}
```

Decorator `@Global()` membuat module bercakupan global. Daftarkan global module **hanya sekali**, biasanya di root module atau core module. Pada contoh di atas, provider `CatsService` tersedia di mana-mana, dan module yang menyuntikkannya tidak perlu menambahkan `CatsModule` ke array `imports` mereka.

> info **Petunjuk** Menjadikan semuanya global bukanlah praktik desain yang direkomendasikan. Global module mengurangi boilerplate, tetapi array `imports` membuat API suatu module tersedia bagi module lain dengan cara yang terkendali dan eksplisit. Hal ini menjaga struktur aplikasi tetap mudah dipelihara, hanya membagikan bagian module yang dibutuhkan oleh yang lain, dan menghindari keterkaitan yang tidak perlu antara bagian-bagian aplikasi yang tidak saling berhubungan.

#### Dynamic module

Dynamic module memungkinkan Anda membuat module yang dikonfigurasi pada saat runtime. Module ini berguna ketika provider suatu module bergantung pada opsi yang diberikan oleh module yang mengimpornya. Sebagai contoh, `FeatureFlagsModule` berikut menerima feature flag aplikasi melalui method statis `forRoot()` miliknya:

```typescript
@@filename(feature-flags.module)
import { DynamicModule, Module } from '@nestjs/common';
import { FEATURE_FLAGS } from './feature-flags.constants.js';
import { FeatureFlagsService } from './feature-flags.service.js';

@Module({
  providers: [FeatureFlagsService],
  exports: [FeatureFlagsService],
})
export class FeatureFlagsModule {
  static forRoot(flags: Record<string, boolean>): DynamicModule {
    return {
      module: FeatureFlagsModule,
      providers: [{ provide: FEATURE_FLAGS, useValue: flags }],
    };
  }
}
@@switch
import { Module } from '@nestjs/common';
import { FEATURE_FLAGS } from './feature-flags.constants.js';
import { FeatureFlagsService } from './feature-flags.service.js';

@Module({
  providers: [FeatureFlagsService],
  exports: [FeatureFlagsService],
})
export class FeatureFlagsModule {
  static forRoot(flags) {
    return {
      module: FeatureFlagsModule,
      providers: [{ provide: FEATURE_FLAGS, useValue: flags }],
    };
  }
}
```

Token injeksi `FEATURE_FLAGS` adalah konstanta biasa (`export const FEATURE_FLAGS = 'FEATURE_FLAGS';`), seperti yang dijelaskan dalam [Token provider non-class](/fundamentals/custom-providers#non-class-based-provider-tokens).

> info **Petunjuk** Method `forRoot()` dapat mengembalikan dynamic module baik secara sinkron maupun asinkron (yaitu, melalui `Promise`).

Property yang dikembalikan oleh `forRoot()` **memperluas** (bukan menimpa) metadata yang didefinisikan dalam decorator `@Module()`. Oleh karena itu, module yang dihasilkan memiliki baik `FeatureFlagsService` yang dideklarasikan secara statis maupun provider `FEATURE_FLAGS` yang didaftarkan secara dinamis. Karena keduanya milik module yang sama, service tersebut dapat menyuntikkan flag:

```typescript
@@filename(feature-flags.service)
import { Inject, Injectable } from '@nestjs/common';
import { FEATURE_FLAGS } from './feature-flags.constants.js';

@Injectable()
export class FeatureFlagsService {
  constructor(
    @Inject(FEATURE_FLAGS) private readonly flags: Record<string, boolean>,
  ) {}

  isEnabled(flag: string): boolean {
    return this.flags[flag] ?? false;
  }
}
@@switch
import { Dependencies, Injectable } from '@nestjs/common';
import { FEATURE_FLAGS } from './feature-flags.constants.js';

@Injectable()
@Dependencies(FEATURE_FLAGS)
export class FeatureFlagsService {
  constructor(flags) {
    this.flags = flags;
  }

  isEnabled(flag) {
    return this.flags[flag] ?? false;
  }
}
```

Module tersebut hanya mengekspor `FeatureFlagsService`, sehingga flag itu sendiri tetap menjadi detail implementasi dari module.

Impor dan konfigurasikan `FeatureFlagsModule` sebagai berikut:

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { FeatureFlagsModule } from './feature-flags/feature-flags.module.js';

@Module({
  imports: [
    FeatureFlagsModule.forRoot({
      newCheckout: true,
      betaDashboard: false,
    }),
  ],
})
export class AppModule {}
```

Hanya module yang mengimpor `FeatureFlagsModule.forRoot()` yang dapat menyuntikkan `FeatureFlagsService`. Memanggil `forRoot()` lagi di module lain akan membuat instance kedua yang dikonfigurasi secara terpisah. Untuk berbagi satu instance, konfigurasikan module sekali dan ekspor ulang. Untuk mengekspor ulang dynamic module, cantumkan class module di array `exports`, tanpa memanggil `forRoot()` lagi:

```typescript
@@filename(core.module)
import { Module } from '@nestjs/common';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module.js';

@Module({
  imports: [
    FeatureFlagsModule.forRoot({
      newCheckout: true,
      betaDashboard: false,
    }),
  ],
  exports: [FeatureFlagsModule],
})
export class CoreModule {}
```

Setiap module yang mengimpor `CoreModule` kini dapat menyuntikkan `FeatureFlagsService`, dan semuanya berbagi flag yang sama.

Sebagai alternatif, untuk mendaftarkan dynamic module dalam cakupan global, atur property `global` ke `true` pada objek yang dikembalikan oleh `forRoot()`. `FeatureFlagsService` kemudian menjadi dapat disuntikkan di mana-mana, tanpa mengimpor module apa pun:

```typescript
return {
  global: true,
  module: FeatureFlagsModule,
  providers: [{ provide: FEATURE_FLAGS, useValue: flags }],
};
```

> warning **Peringatan** Seperti yang disebutkan di atas, menjadikan semuanya global **bukanlah keputusan desain yang baik**.

Opsi yang hanya diketahui pada saat runtime, seperti nilai yang dibaca oleh `ConfigService`, memerlukan varian asinkron dari `forRoot()`. Bab [Dynamic modules](/fundamentals/dynamic-modules) membahas hal ini dan lainnya.

> info **Petunjuk** Untuk mempelajari cara membuat dynamic module yang sangat dapat disesuaikan dengan `ConfigurableModuleBuilder`, lihat bagian [Configurable module builder](/fundamentals/dynamic-modules#builder-module-yang-dapat-dikonfigurasi).
