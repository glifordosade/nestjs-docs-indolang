### Provider

Provider adalah konsep inti dalam Nest. Banyak class dasar Nest, seperti service, repository, factory, dan helper, dapat diperlakukan sebagai provider. Ide utama di balik provider adalah bahwa ia dapat **di-inject** sebagai dependency, sehingga memungkinkan objek membentuk hubungan satu sama lain. Runtime Nest yang menangani "penghubungan" objek-objek ini.

<figure><img class="illustrative-image" src="/assets/Components_1.png" /></figure>

Pada bab sebelumnya, kita telah membangun `CatsController` dasar. Controller sebaiknya menangani request HTTP dan mendelegasikan tugas yang lebih kompleks kepada **provider**. Dalam bentuknya yang paling sederhana, provider adalah class JavaScript biasa yang tercantum dalam array `providers` milik sebuah module. Untuk detail lebih lanjut, lihat bab [Modules](/modules).

> info **Petunjuk** Nest memungkinkan Anda merancang dan mengorganisasi dependency secara berorientasi objek, sehingga praktik yang baik adalah mengikuti [prinsip SOLID](https://en.wikipedia.org/wiki/SOLID).

#### Service

Mari kita mulai dengan membuat `CatsService`. Service ini menangani penyimpanan dan pengambilan data untuk `CatsController`. Karena mengenkapsulasi logika aplikasi, service ini merupakan kandidat yang tepat untuk menjadi provider.

```typescript
@@filename(cats.service)
import { Injectable } from '@nestjs/common';
import type { Cat } from './interfaces/cat.interface.js';

@Injectable()
export class CatsService {
  private readonly cats: Cat[] = [];

  create(cat: Cat) {
    this.cats.push(cat);
  }

  findAll(): Cat[] {
    return this.cats;
  }
}
@@switch
import { Injectable } from '@nestjs/common';

@Injectable()
export class CatsService {
  constructor() {
    this.cats = [];
  }

  create(cat) {
    this.cats.push(cat);
  }

  findAll() {
    return this.cats;
  }
}
```

> info **Petunjuk** Untuk membuat service menggunakan CLI, jalankan `$ nest g service cats`.

`CatsService` adalah class dasar dengan satu property dan dua method. Tambahan utamanya adalah decorator `@Injectable()`. Decorator ini melampirkan metadata ke class tersebut, yang menyatakan bahwa `CatsService` dapat dikelola oleh container [IoC](https://en.wikipedia.org/wiki/Inversion_of_control) Nest.

Contoh ini juga menggunakan interface `Cat`:

```typescript
@@filename(interfaces/cat.interface)
export interface Cat {
  name: string;
  age: number;
  breed: string;
}
```

Sekarang setelah kita memiliki service untuk menyimpan dan mengambil data kucing, mari kita gunakan di dalam `CatsController`:

```typescript
@@filename(cats.controller)
import { Controller, Get, Post, Body } from '@nestjs/common';
import { CreateCatDto } from './dto/create-cat.dto.js';
import { CatsService } from './cats.service.js';
import type { Cat } from './interfaces/cat.interface.js';

@Controller('cats')
export class CatsController {
  constructor(private catsService: CatsService) {}

  @Post()
  async create(@Body() createCatDto: CreateCatDto) {
    this.catsService.create(createCatDto);
  }

  @Get()
  async findAll(): Promise<Cat[]> {
    return this.catsService.findAll();
  }
}
@@switch
import { Controller, Get, Post, Body, Bind, Dependencies } from '@nestjs/common';
import { CatsService } from './cats.service.js';

@Controller('cats')
@Dependencies(CatsService)
export class CatsController {
  constructor(catsService) {
    this.catsService = catsService;
  }

  @Post()
  @Bind(Body())
  async create(createCatDto) {
    this.catsService.create(createCatDto);
  }

  @Get()
  async findAll() {
    return this.catsService.findAll();
  }
}
```

`CatsService` **di-inject** melalui constructor class. Bagian berikutnya menjelaskan cara Nest me-resolve-nya.

#### Dependency injection

Nest dibangun di atas pola desain **dependency injection**. Untuk pengantar mengenai konsep ini, lihat [dokumentasi Angular](https://angular.dev/guide/di).

Nest me-resolve dependency berdasarkan tipenya. Pada contoh di bawah, Nest me-resolve `catsService` dengan menyediakan instance dari `CatsService`. Dengan scope default (singleton), Nest membuat instance tersebut satu kali dan membagikannya ke setiap class yang bergantung padanya. Nest kemudian meneruskan instance tersebut ke constructor controller:

```typescript
constructor(private catsService: CatsService) {}
```

Satu baris ini melakukan dua hal:

- Kata kunci `private` menjadikan `catsService` sebagai **parameter property** TypeScript: ia mendeklarasikan anggota `catsService` pada class dan menetapkan argumen constructor ke dalamnya, sehingga Anda tidak perlu menulis `this.catsService = catsService` sendiri.
- Anotasi tipe `CatsService` adalah acuan yang digunakan Nest untuk melakukan resolve. Pada waktu kompilasi, TypeScript memancarkan tipe parameter constructor sebagai metadata, dan container membaca metadata tersebut untuk menentukan provider mana yang akan disediakan.

> warning **Peringatan** Karena proses resolve bergantung pada tipe yang dipancarkan, anotasi tersebut harus merujuk pada sesuatu yang ada saat runtime, yaitu sebuah **class**. Interface dan type alias akan dihapus selama kompilasi. Jika `AppConfig` adalah sebuah interface, `constructor(private config: AppConfig)` membuat Nest tidak memiliki token untuk dicari, dan aplikasi akan gagal saat startup dengan error "Nest can't resolve dependencies". Hal yang sama terjadi ketika Anda mengimpor sebuah class dengan `import type`, karena impor tersebut juga dihapus. Untuk meng-inject sesuatu yang bukan class, daftarkan di bawah sebuah token dan inject secara eksplisit dengan `@Inject()`, seperti yang dijelaskan di [Custom providers](/fundamentals/custom-providers#interfaces-and-abstract-classes).

#### Scope

Secara default, masa hidup ("scope") sebuah provider sesuai dengan lifecycle aplikasi. Saat aplikasi melakukan bootstrap, Nest me-resolve setiap dependency, yang berarti setiap provider diinstansiasi. Begitu pula, saat aplikasi dimatikan, setiap provider dihancurkan. Anda juga dapat memberikan scope berbeda pada provider, misalnya menjadikannya **request-scoped** sehingga masa hidupnya terikat pada satu request individual. Lihat bab [Injection scopes](/fundamentals/injection-scopes) untuk detailnya.

<app-banner-courses></app-banner-courses>

#### Custom provider

Nest memiliki container inversion of control (IoC) bawaan yang mengelola hubungan antar provider. Container ini mendasari dependency injection dan mendukung lebih dari sekadar provider berbasis class yang telah ditunjukkan sejauh ini: Anda juga dapat mendefinisikan provider dengan nilai biasa, class, dan factory sinkron maupun async. Untuk contohnya, lihat bab [Custom providers](/fundamentals/custom-providers).

#### Provider opsional

Beberapa dependency tidak selalu diperlukan. Misalnya, sebuah class mungkin bergantung pada **objek konfigurasi** tetapi kembali ke nilai default ketika tidak ada yang disediakan. Dependency semacam itu bersifat opsional, dan ketiadaannya tidak boleh menyebabkan error.

Untuk menandai dependency sebagai opsional, terapkan decorator `@Optional()` pada parameter constructor:

```typescript
import { Injectable, Optional, Inject } from '@nestjs/common';

@Injectable()
export class HttpService<T> {
  constructor(@Optional() @Inject('HTTP_OPTIONS') private httpClient: T) {}
}
```

Contoh ini meng-inject custom provider, sehingga meneruskan **token** kustom `HTTP_OPTIONS` ke `@Inject()`. Contoh sebelumnya menggunakan injection berbasis constructor, di mana setiap dependency diidentifikasi berdasarkan class-nya di signature constructor. Untuk informasi lebih lanjut tentang custom provider dan tokennya, lihat bab [Custom providers](/fundamentals/custom-providers).

`@Optional()` hanya memengaruhi apa yang terjadi ketika provider _tidak ada_: jika tidak ada yang terdaftar di bawah `HTTP_OPTIONS`, Nest meng-inject `undefined` alih-alih gagal saat startup. Oleh karena itu, class tersebut bertanggung jawab atas fallback-nya, biasanya dengan menggabungkan nilai yang di-inject, jika ada, di atas sekumpulan nilai default.

#### Injection berbasis property

Contoh sejauh ini menggunakan injection berbasis constructor, di mana provider di-inject melalui constructor. Dalam beberapa kasus, **injection berbasis property** lebih praktis. Misalnya, jika sebuah base class bergantung pada satu atau lebih provider, meneruskannya ke atas melalui `super()` dari setiap subclass menjadi merepotkan. Sebagai gantinya, Anda dapat menerapkan decorator `@Inject()` langsung pada sebuah property:

```typescript
import { Injectable, Inject } from '@nestjs/common';

@Injectable()
export class HttpService<T> {
  @Inject('HTTP_OPTIONS')
  private readonly httpClient: T;
}
```

> warning **Peringatan** Jika class Anda tidak memperluas class lain, utamakan injection **berbasis constructor**. Constructor menyatakan secara eksplisit dependency apa saja yang dibutuhkan oleh class tersebut, sehingga kode lebih mudah diikuti dibandingkan property yang dianotasi dengan `@Inject()`.

#### Pendaftaran provider

Dengan adanya provider (`CatsService`) dan konsumen (`CatsController`), Anda perlu mendaftarkan service tersebut ke Nest agar dapat melakukan injection. Untuk melakukannya, tambahkan service ke array `providers` pada decorator `@Module()` di file module (`app.module.ts`):

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { CatsController } from './cats/cats.controller.js';
import { CatsService } from './cats/cats.service.js';

@Module({
  controllers: [CatsController],
  providers: [CatsService],
})
export class AppModule {}
```

Nest kini dapat me-resolve dependency dari class `CatsController`.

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
<div class="item">cats.service.ts</div>
</div>
<div class="item">app.module.ts</div>
<div class="item">main.ts</div>
</div>
</div>

#### Instansiasi manual

Sejauh ini, Nest telah me-resolve dependency secara otomatis. Dalam beberapa kasus, Anda mungkin perlu keluar dari sistem dependency injection dan mengambil atau menginstansiasi provider secara manual. Dua teknik berikut mencakup kasus tersebut:

- Untuk mengambil instance yang sudah ada atau menginstansiasi provider secara dinamis, gunakan `ModuleRef`, yang dijelaskan di bab [Module reference](/fundamentals/module-ref).
- Untuk mendapatkan provider di dalam fungsi `bootstrap()` (misalnya, untuk aplikasi standalone atau untuk menggunakan service konfigurasi selama proses bootstrap), lihat [Standalone applications](/standalone-applications).
