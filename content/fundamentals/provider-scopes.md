### Scope injeksi

Jika Anda berasal dari latar belakang bahasa pemrograman yang berbeda, Anda mungkin terkejut mengetahui bahwa di Nest, hampir semuanya dibagikan ke seluruh request yang masuk: connection pool ke basis data, layanan singleton dengan state global, dan sebagainya. Node.js tidak mengikuti model request/response stateless multi-thread, di mana setiap request diproses oleh thread terpisah. Oleh karena itu, penggunaan instance singleton sepenuhnya **aman** dalam aplikasi Nest.

Namun, ada kasus-kasus khusus di mana masa hidup berbasis request merupakan perilaku yang diinginkan, misalnya caching per-request dalam aplikasi GraphQL, pelacakan request, dan multi-tenancy. Scope injeksi memungkinkan Anda memperoleh masa hidup provider yang Anda butuhkan.

#### Scope provider

Sebuah provider dapat memiliki salah satu dari scope berikut:

<table>
  <tr>
    <td><code>DEFAULT</code></td>
    <td>Satu instance provider dibagikan ke seluruh aplikasi. Masa hidup instance terikat langsung dengan lifecycle aplikasi. Setelah aplikasi selesai di-bootstrap, semua provider singleton telah diinstansiasi. Scope singleton adalah default.</td>
  </tr>
  <tr>
    <td><code>REQUEST</code></td>
    <td>Instance provider baru dibuat secara eksklusif untuk setiap <strong>request</strong> yang masuk. Instance tersebut akan dibersihkan oleh garbage collector setelah request selesai diproses.</td>
  </tr>
  <tr>
    <td><code>TRANSIENT</code></td>
    <td>Provider transient tidak dibagikan antar konsumen. Setiap konsumen yang menginjeksi provider transient menerima instance baru yang khusus.</td>
  </tr>
</table>

> info **Petunjuk** Scope singleton **direkomendasikan** untuk sebagian besar kasus penggunaan. Berbagi provider antar konsumen dan antar request berarti sebuah instance dapat di-cache, dan inisialisasinya hanya terjadi sekali, yaitu saat startup aplikasi.

#### Penggunaan

Tentukan scope injeksi dengan meneruskan property `scope` ke objek opsi decorator `@Injectable()`:

```typescript
import { Injectable, Scope } from '@nestjs/common';

@Injectable({ scope: Scope.REQUEST })
export class CatsService {}
```

Serupa dengan itu, untuk [custom provider](/fundamentals/custom-providers), atur property `scope` dalam bentuk panjang (long-hand) dari pendaftaran provider:

```typescript
{
  provide: 'CACHE_MANAGER',
  useClass: CacheManager,
  scope: Scope.TRANSIENT,
}
```

> info **Petunjuk** Impor enum `Scope` dari `@nestjs/common`.

Scope singleton adalah default dan tidak perlu dideklarasikan. Jika Anda ingin mendeklarasikan provider dengan scope singleton secara eksplisit, gunakan nilai `Scope.DEFAULT` untuk property `scope`.

> info **Petunjuk** Mulai dari NestJS v12, WebSocket gateway mendukung provider ber-scope request. Scope tersebut terikat pada koneksi socket, bukan pada satu pesan saja. Lihat [Gateway ber-scope request](/websockets/gateways#gateway-request-scoped).

> warning **Perhatian** Beberapa provider harus bertindak sebagai singleton dan tidak boleh menggunakan provider ber-scope request, seperti [_strategi Passport_](/recipes/passport#strategi-request-scoped) atau _controller Cron_.

#### Scope controller

Controller juga dapat memiliki scope, yang berlaku untuk semua route handler yang dideklarasikan dalam controller tersebut. Seperti scope provider, scope controller menentukan masa hidupnya. Untuk controller ber-scope request, instance baru dibuat untuk setiap request yang masuk dan akan dibersihkan oleh garbage collector setelah request selesai diproses.

Deklarasikan scope controller dengan property `scope` dari objek `ControllerOptions`:

```typescript
@Controller({
  path: 'cats',
  scope: Scope.REQUEST,
})
export class CatsController {}
```

> warning **Peringatan** Controller hanya mendukung scope `DEFAULT` dan `REQUEST`. Tidak ada class lain yang menginjeksi controller, sehingga controller dengan `Scope.TRANSIENT` tidak pernah dikonstruksi. Mulai dari NestJS v12.7, Nest mencatat peringatan untuk hal tersebut saat startup.

#### Hierarki scope

Scope `REQUEST` merambat naik ke atas rantai injeksi. Sebuah controller yang bergantung pada provider ber-scope request akan menjadi ber-scope request juga.

Perhatikan grafik dependensi berikut: `CatsController <- CatsService <- CatsRepository`. Jika `CatsService` ber-scope request (dan yang lainnya adalah singleton default), `CatsController` menjadi ber-scope request karena bergantung pada layanan yang diinjeksi tersebut. `CatsRepository`, yang tidak bergantung pada `CatsService`, tetap ber-scope singleton.

Dependensi ber-scope transient tidak mengikuti pola tersebut. Jika `DogsService` yang ber-scope singleton menginjeksi provider transient `LoggerService`, ia akan menerima instance baru darinya. Namun, `DogsService` tetap ber-scope singleton, sehingga menginjeksinya di mana pun _tidak_ menghasilkan instance baru dari `DogsService`. Jika Anda menginginkan perilaku tersebut, tandai juga `DogsService` secara eksplisit sebagai `TRANSIENT`.

<app-banner-courses></app-banner-courses>

#### Request provider

Dalam aplikasi berbasis server HTTP (misalnya menggunakan `@nestjs/platform-express` atau `@nestjs/platform-fastify`), Anda mungkin ingin mengakses referensi ke objek request asli saat menggunakan provider ber-scope request. Untuk melakukannya, injeksikan objek `REQUEST`.

Provider `REQUEST` pada dasarnya ber-scope request, sehingga Anda tidak perlu menentukan scope `REQUEST` secara eksplisit saat menggunakannya (jika Anda melakukannya, hal tersebut akan diabaikan). Setiap provider yang bergantung pada provider ber-scope request secara otomatis mengadopsi scope request, dan perilaku ini tidak dapat diubah.

```typescript
import { Injectable, Scope, Inject } from '@nestjs/common';
import { REQUEST } from '@nestjs/core';
import type { Request } from 'express';

@Injectable({ scope: Scope.REQUEST })
export class CatsService {
  constructor(@Inject(REQUEST) private request: Request) {}
}
```

Karena perbedaan platform dan protokol yang mendasarinya, Anda mengakses request yang masuk dengan sedikit berbeda pada aplikasi microservice atau GraphQL. Dalam aplikasi [GraphQL](/graphql/quick-start), injeksikan `CONTEXT` sebagai pengganti `REQUEST`:

```typescript
import { Injectable, Scope, Inject } from '@nestjs/common';
import { CONTEXT } from '@nestjs/graphql';

@Injectable({ scope: Scope.REQUEST })
export class CatsService {
  constructor(@Inject(CONTEXT) private context) {}
}
```

Kemudian konfigurasikan nilai `context` Anda (di dalam `GraphQLModule`) agar berisi `request` sebagai sebuah property.

#### Inquirer provider

Untuk mendapatkan class tempat sebuah provider dikonstruksi, misalnya pada provider logging atau metrik, injeksikan token `INQUIRER`:

```typescript
import { Inject, Injectable, Scope } from '@nestjs/common';
import { INQUIRER } from '@nestjs/core';

@Injectable({ scope: Scope.TRANSIENT })
export class HelloService {
  constructor(@Inject(INQUIRER) private parentClass: object) {}

  sayHello(message: string) {
    console.log(`${this.parentClass?.constructor?.name}: ${message}`);
  }
}
```

Kemudian gunakan seperti berikut:

```typescript
import { Injectable } from '@nestjs/common';
import { HelloService } from './hello.service.js';

@Injectable()
export class AppService {
  constructor(private helloService: HelloService) {}

  getRoot(): string {
    this.helloService.sayHello('My name is getRoot');

    return 'Hello world!';
  }
}
```

Pada contoh di atas, ketika `AppService#getRoot` dipanggil, `"AppService: My name is getRoot"` akan dicatat ke konsol.

#### Performa

Provider ber-scope request memengaruhi performa aplikasi. Meskipun Nest meng-cache metadata sebanyak mungkin, Nest tetap harus membuat instance dari class Anda pada setiap request, yang memperlambat rata-rata waktu response dan hasil benchmark secara keseluruhan. Kecuali sebuah provider memang harus ber-scope request, kami sangat menyarankan penggunaan scope singleton default.

> info **Petunjuk** Aplikasi yang dirancang dengan baik dan menggunakan provider ber-scope request seharusnya tidak mengalami peningkatan latensi lebih dari ~5%.

Banyak provider ber-scope request hanya untuk membaca nilai yang dimiliki oleh request saat ini: pengguna yang terautentikasi, tenant, atau lokal (locale). Untuk itu, penyimpanan per-request berbasis `AsyncLocalStorage` menjaga setiap provider tetap singleton dan bekerja dengan cara yang sama pada handler HTTP, handler pesan microservice, dan queue job. Jika aplikasi Anda menggunakan [NestJS Observe](/observability/overview), aplikasi tersebut sudah menyediakan penyimpanan seperti itu untuk setiap request, pesan, dan job yang diinstrumentasi: tulis ke dalamnya dengan `TracerService.setAttribute()` dan baca dari mana saja di hilir dengan `getAttribute()`, tanpa perubahan scope dan tanpa penyimpanan sendiri yang perlu dikelola. Lihat [Async local storage](/recipes/async-local-storage#nestjs-observe) untuk detail dan alternatif lainnya.

#### Provider tahan lama (durable)

Seperti yang disebutkan pada bagian sebelumnya, provider dengan cakupan request (request-scoped) dapat meningkatkan latensi, karena memiliki setidaknya satu provider request-scoped (yang di-inject ke dalam instance controller, atau lebih dalam lagi, ke dalam salah satu provider-nya) juga membuat controller tersebut menjadi request-scoped. Controller kemudian harus dibuat ulang (diinstansiasi) untuk setiap request individual dan dibersihkan oleh garbage collector setelahnya. Sebagai contoh, untuk 30 ribu request secara paralel, terdapat 30 ribu instance sementara dari controller tersebut (beserta provider request-scoped miliknya).

Jika sebuah provider umum yang menjadi ketergantungan sebagian besar provider lain (bayangkan koneksi database atau layanan logger) bersifat request-scoped, semua provider tersebut secara otomatis juga menjadi request-scoped. Hal ini dapat menimbulkan tantangan pada **aplikasi multi-tenant**, terutama aplikasi yang memiliki provider "sumber data" terpusat yang bersifat request-scoped yang membaca header atau token dari objek request dan, berdasarkan nilainya, mengambil koneksi database atau schema yang sesuai untuk tenant tersebut.

Sebagai contoh, misalkan aplikasi Anda digunakan oleh 10 pelanggan berbeda. Setiap pelanggan memiliki **sumber data khusus miliknya sendiri**, dan Anda ingin memastikan pelanggan A tidak pernah dapat mengakses database pelanggan B. Salah satu cara untuk mencapai hal ini adalah dengan mendeklarasikan provider "sumber data" request-scoped yang menentukan "pelanggan saat ini" dari objek request dan mengambil database yang sesuai. Pendekatan ini mengubah aplikasi Anda menjadi aplikasi multi-tenant hanya dalam beberapa menit. Kekurangan utamanya adalah sebagian besar komponen aplikasi Anda kemungkinan besar bergantung pada provider "sumber data", sehingga komponen-komponen tersebut secara implisit menjadi request-scoped, yang menurunkan performa aplikasi Anda.

Dengan hanya 10 pelanggan, Anda dapat memiliki 10 [sub-pohon DI](/fundamentals/module-ref#resolving-scoped-providers) individual, satu per pelanggan, daripada membuat ulang setiap pohon untuk setiap request. Jika provider Anda tidak bergantung pada property apa pun yang benar-benar unik untuk setiap request (misalnya, UUID request), melainkan pada atribut spesifik yang memungkinkan Anda mengelompokkan (mengklasifikasikan) request, tidak ada alasan untuk _membuat ulang sub-pohon DI_ pada setiap request yang masuk.

Di sinilah **provider durable** berperan.

Sebelum menandai provider sebagai durable, Anda harus mendaftarkan sebuah **strategi** yang memberi tahu Nest apa saja "atribut request umum" tersebut, dan menyediakan logika yang mengelompokkan request, yaitu mengaitkannya dengan sub-pohon DI yang sesuai.

```typescript
import {
  HostComponentInfo,
  ContextId,
  ContextIdFactory,
  ContextIdStrategy,
} from '@nestjs/core';
import type { Request } from 'express';

const tenants = new Map<string, ContextId>();

export class AggregateByTenantContextIdStrategy implements ContextIdStrategy {
  attach(contextId: ContextId, request: Request) {
    const tenantId = request.headers['x-tenant-id'] as string;
    let tenantSubTreeId: ContextId;

    if (tenants.has(tenantId)) {
      tenantSubTreeId = tenants.get(tenantId);
    } else {
      tenantSubTreeId = ContextIdFactory.create();
      tenants.set(tenantId, tenantSubTreeId);
    }

    // If tree is not durable, return the original "contextId" object
    return (info: HostComponentInfo) =>
      info.isTreeDurable ? tenantSubTreeId : contextId;
  }
}
```

> info **Petunjuk** Seperti cakupan request, sifat durable merambat naik ke rantai injection. Jika A bergantung pada B yang ditandai sebagai `durable`, maka A secara implisit juga menjadi durable, asalkan semua dependensi request-scoped lain milik A juga durable (dan kecuali A dideklarasikan secara eksplisit dengan `Scope.REQUEST` dan `durable: false`).

> warning **Peringatan** Strategi ini tidak ideal untuk aplikasi dengan jumlah tenant yang sangat besar.

Nilai yang dikembalikan dari method `attach` memberi tahu Nest pengidentifikasi konteks mana yang harus digunakan untuk host tertentu. Dalam kasus ini, kita menentukan bahwa `tenantSubTreeId` harus digunakan sebagai pengganti objek `contextId` asli yang dibuat secara otomatis ketika komponen host (misalnya, controller request-scoped) ditandai sebagai durable (Anda akan mempelajari cara menandai provider sebagai durable di bawah ini). Selain itu, pada contoh di atas, **tidak ada payload** yang didaftarkan (payload adalah provider `REQUEST`/`CONTEXT` yang merepresentasikan "root", yaitu induk dari sub-pohon).

Untuk mendaftarkan payload bagi pohon durable, gunakan konstruksi berikut sebagai gantinya:

```typescript
// The return of `AggregateByTenantContextIdStrategy#attach` method:
return {
  resolve: (info: HostComponentInfo) =>
    info.isTreeDurable ? tenantSubTreeId : contextId,
  payload: { tenantId },
};
```

Sekarang, setiap kali Anda melakukan inject provider `REQUEST` (atau `CONTEXT` untuk aplikasi GraphQL) dengan `@Inject(REQUEST)`/`@Inject(CONTEXT)`, objek `payload` akan di-inject (dalam kasus ini terdiri dari satu property, `tenantId`).

> warning **Peringatan** Ketika controller atau gateway yang menangani sebuah request bersifat durable, `REQUEST` adalah `payload` untuk setiap provider pada request tersebut, termasuk guard, interceptor, dan pipe request-scoped yang tidak bersifat durable. Bacalah request dari [`ExecutionContext`](/fundamentals/execution-context) di sana.

Untuk provider yang tidak bersifat durable, property dari `payload` disalin ke objek request, di mana property tersebut akan menggantikan property dengan nama yang sama. Pilih nama yang tidak digunakan oleh request, seperti `tenantId`.

Setelah strategi ini siap, daftarkan di mana saja dalam kode Anda (berlaku secara global), misalnya di file `main.ts`:

```typescript
ContextIdFactory.apply(new AggregateByTenantContextIdStrategy());
```

> info **Petunjuk** Class `ContextIdFactory` diimpor dari package `@nestjs/core`.

Selama pendaftaran dilakukan sebelum request mana pun masuk ke aplikasi Anda, semuanya akan berjalan sebagaimana mestinya.

Terakhir, untuk mengubah provider biasa menjadi provider durable, atur flag `durable` menjadi `true` dan ubah cakupannya menjadi `Scope.REQUEST`. Nest hanya membaca flag `durable` pada provider yang dideklarasikan secara eksplisit dengan `Scope.REQUEST`; provider yang hanya bersifat request-scoped secara implisit (melalui dependensinya) mewarisi sifat durable dari dependensi tersebut, seperti yang dijelaskan pada petunjuk di atas.

```typescript
import { Injectable, Scope } from '@nestjs/common';

@Injectable({ scope: Scope.REQUEST, durable: true })
export class CatsService {}
```

Demikian pula, untuk [provider kustom](/fundamentals/custom-providers), atur property `durable` pada bentuk panjang (long-hand) dari pendaftaran provider:

```typescript
{
  provide: 'foobar',
  useFactory: () => { ... },
  scope: Scope.REQUEST,
  durable: true,
}
```

> info **Petunjuk** Untuk penggunaan provider durable dalam aplikasi multi-tenant yang lengkap dengan jumlah sub-pohon yang terbatas, ikuti [Membangun backend SaaS multi-tenant di Node.js](/tutorials/multi-tenant-saas#berikan-setiap-organisasi-sub-tree-di-sendiri).
