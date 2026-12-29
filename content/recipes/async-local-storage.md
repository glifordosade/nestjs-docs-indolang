### Async Local Storage

`AsyncLocalStorage` adalah sebuah [API Node.js](https://nodejs.org/api/async_context.html#class-asynclocalstorage) (berdasarkan API `async_hooks`) yang menyediakan cara alternatif untuk menyebarkan state lokal ke seluruh aplikasi tanpa meneruskannya secara eksplisit sebagai parameter fungsi. Ini mirip dengan thread-local storage di bahasa pemrograman lain.

Gagasan utama Async Local Storage adalah Anda dapat _membungkus_ pemanggilan fungsi dengan panggilan `AsyncLocalStorage#run`. Semua kode yang dipanggil di dalam pemanggilan yang dibungkus tersebut mendapatkan akses ke `store` yang sama, yang bersifat unik untuk setiap rantai pemanggilan.

Dalam konteks NestJS, ini berarti jika Anda menemukan tempat di dalam lifecycle request untuk membungkus sisa kode request tersebut, Anda dapat mengakses dan memodifikasi state yang hanya terlihat oleh request tersebut. Ini dapat menjadi alternatif bagi provider bercakupan REQUEST, dengan menghindari beberapa keterbatasannya.

Sebagai alternatif, Anda dapat menggunakan ALS untuk menyebarkan konteks hanya untuk sebagian sistem (misalnya, objek _transaction_) tanpa meneruskannya secara eksplisit antar layanan, yang dapat meningkatkan isolasi dan enkapsulasi.

Jika aplikasi Anda diinstrumentasi dengan [NestJS Observe](/observability/overview), Anda sudah memiliki store bercakupan request dan tidak perlu membuatnya sendiri. Lihat bagian [NestJS Observe](/recipes/async-local-storage#nestjs-observe) di bawah ini.

#### Implementasi kustom

Framework inti NestJS tidak menyediakan abstraksi bawaan untuk `AsyncLocalStorage`, jadi mari kita bahas cara mengimplementasikannya sendiri untuk kasus HTTP paling sederhana, agar mendapatkan pemahaman yang lebih baik mengenai keseluruhan konsepnya:

> info **Petunjuk** Untuk solusi siap pakai, lihat bagian [`@nestjs/observe`](/recipes/async-local-storage#nestjs-observe) dan [`nestjs-cls`](/recipes/async-local-storage#nestjs-cls) di bawah ini.

1. Pertama, buat instance baru dari `AsyncLocalStorage` di berkas kode sumber bersama. Karena kita menggunakan NestJS, mari kita ubah juga menjadi sebuah module dengan custom provider.

```ts
@@filename(als.module)
@Module({
  providers: [
    {
      provide: AsyncLocalStorage,
      useValue: new AsyncLocalStorage(),
    },
  ],
  exports: [AsyncLocalStorage],
})
export class AlsModule {}
```
> info **Petunjuk** `AsyncLocalStorage` diimpor dari `node:async_hooks`.

2. Kita hanya berfokus pada HTTP, jadi mari kita gunakan middleware untuk membungkus fungsi `next` dengan `AsyncLocalStorage#run`. Karena middleware adalah hal pertama yang diterima sebuah request, ini membuat `store` tersedia di semua enhancer dan bagian lain dari sistem.

```ts
@@filename(app.module)
@Module({
  imports: [AlsModule],
  providers: [CatsService],
  controllers: [CatsController],
})
export class AppModule implements NestModule {
  constructor(
    // inject the AsyncLocalStorage in the module constructor,
    private readonly als: AsyncLocalStorage
  ) {}

  configure(consumer: MiddlewareConsumer) {
    // bind the middleware,
    consumer
      .apply((req, res, next) => {
        // populate the store with some default values
        // based on the request,
        const store = {
          userId: req.headers['x-user-id'],
        };
        // and pass the "next" function as callback
        // to the "als.run" method together with the store.
        this.als.run(store, () => next());
      })
      .forRoutes('*path');
  }
}
@@switch
@Module({
  imports: [AlsModule],
  providers: [CatsService],
  controllers: [CatsController],
})
@Dependencies(AsyncLocalStorage)
export class AppModule {
  constructor(als) {
    // inject the AsyncLocalStorage in the module constructor,
    this.als = als;
  }

  configure(consumer) {
    // bind the middleware,
    consumer
      .apply((req, res, next) => {
        // populate the store with some default values
        // based on the request,
        const store = {
          userId: req.headers['x-user-id'],
        };
        // and pass the "next" function as callback
        // to the "als.run" method together with the store.
        this.als.run(store, () => next());
      })
      .forRoutes('*path');
  }
}
```

3. Sekarang Anda dapat mengakses instance store lokal di mana saja di dalam lifecycle sebuah request.

```ts
@@filename(cats.service)
@Injectable()
export class CatsService {
  constructor(
    // We can inject the provided ALS instance.
    private readonly als: AsyncLocalStorage,
    private readonly catsRepository: CatsRepository,
  ) {}

  getCatForUser() {
    // The "getStore" method will always return the
    // store instance associated with the given request.
    const userId = this.als.getStore()["userId"] as number;
    return this.catsRepository.getForUser(userId);
  }
}
@@switch
@Injectable()
@Dependencies(AsyncLocalStorage, CatsRepository)
export class CatsService {
  constructor(als, catsRepository) {
    // We can inject the provided ALS instance.
    this.als = als;
    this.catsRepository = catsRepository;
  }

  getCatForUser() {
    // The "getStore" method will always return the
    // store instance associated with the given request.
    const userId = this.als.getStore()["userId"];
    return this.catsRepository.getForUser(userId);
  }
}
```

4. Anda kini memiliki cara untuk berbagi state terkait request tanpa menginjeksi keseluruhan objek `REQUEST`.

> warning **Peringatan** Meskipun teknik ini berguna untuk banyak kasus penggunaan, teknik ini secara inheren mengaburkan alur kode (dengan menciptakan konteks implisit), jadi gunakan secara bertanggung jawab, dan terutama hindari membuat "[God object](https://en.wikipedia.org/wiki/God_object)" kontekstual.

### NestJS Observe

Jika Anda menjalankan [NestJS Observe](/observability/overview), SDK `@nestjs/observe` sudah mengelola sebuah store `AsyncLocalStorage` untuk setiap request, job, dan pesan yang diinstrumentasinya. Store ini membawa konteks trace melalui call stack Anda. `TracerService` mengeksposnya, sehingga state bercakupan request adalah sesuatu yang Anda baca dan tulis, bukan sesuatu yang perlu Anda siapkan: tidak ada module yang perlu ditulis, tidak ada middleware yang perlu dipasang, dan tidak ada yang perlu dihubungkan ulang per transport.

> info **Petunjuk** Ini adalah `TracerService` yang sama dengan yang didokumentasikan di [Instrumentasi manual](/observability/manual-instrumentation). Bagian ini hanya membahas sisi async local storage-nya; span, error yang ditangani, dan metrik kustom dijelaskan di sana.

#### Penyiapan

Tidak diperlukan penyiapan tambahan selain integrasi SDK standar yang dijelaskan di [Observability → SDK](/observability/sdk): instal package-nya, impor `ObserveModule.forRoot()`, dan teruskan `ObserveInstrument` ke `NestFactory.create()`.

```bash
$ npm i @nestjs/observe
```

`ObserveModule` mengekspor `TracerService`, sehingga Anda dapat menginjeksikannya di mana saja dalam aplikasi Anda:

```ts
@@filename(cats.service)
import { Injectable } from '@nestjs/common';
import { TracerService } from '@nestjs/observe';

@Injectable()
export class CatsService {
  constructor(private readonly tracerService: TracerService) {}
}
```

#### Membaca dan menulis store

`setAttribute(key, value)` menulis ke store konteks saat ini, dan `getAttribute(key)` membaca kembali nilainya dari mana saja di hilir pada request yang sama (layanan lain, guard, atau interceptor) tanpa meneruskannya melalui setiap signature fungsi:

```ts
@@filename(cats.controller)
@Get()
findAll(@Req() req: Request) {
  this.tracerService.setAttribute('userId', req.headers['x-user-id']);
  return this.catsService.getCatForUser();
}
```

```ts
@@filename(cats.service)
@Injectable()
export class CatsService {
  constructor(
    private readonly tracerService: TracerService,
    private readonly catsRepository: CatsRepository,
  ) {}

  getCatForUser() {
    const userId = this.tracerService.getAttribute('userId');
    return this.catsRepository.getForUser(userId);
  }
}
```

`getAttribute()` mengembalikan `undefined` untuk key yang belum pernah diatur. Kedua method akan melempar error saat dipanggil di luar konteks yang di-trace, karena tidak ada store untuk dibaca atau ditulis. Jika sebuah nilai memang mungkin dibaca sebelum ada request apa pun, lindungi pemanggilannya dengan sesuai.

#### Memberi tipe pada store

Teruskan bentuk store Anda sebagai argumen tipe pertama dari `TracerService` agar key dan nilainya diperiksa tipenya, termasuk path bersarang:

```ts
interface RequestStore {
  userId: number;
  flags: { betaCheckout: boolean };
}

@Injectable()
export class CatsService {
  constructor(private readonly tracerService: TracerService<RequestStore>) {}

  enableBeta() {
    this.tracerService.setAttribute('flags.betaCheckout', true);
  }
}
```

#### Di luar HTTP

Karena store dibuat oleh instrumentasi dan bukan oleh middleware, store tersebut ada di mana pun SDK melakukan trace terhadap suatu operasi: request HTTP dan GraphQL, pesan gRPC dan `@nestjs/microservices`, serta pekerjaan latar belakang seperti consumer BullMQ dan proses cron. Pola di atas identik pada semuanya. Inilah perbedaan praktisnya dibandingkan implementasi manual berbasis middleware, yang hanya mencakup HTTP.

Store ini juga menyimpan trace ID saat ini, sehingga sekaligus berfungsi sebagai key korelasi untuk log dan layanan hilir. `currentTraceId()` mengembalikannya. Berbeda dengan `getAttribute()`, method ini mengembalikan `null` di luar konteks yang di-trace alih-alih melempar error:

```ts
const traceId = this.tracerService.currentTraceId();
```

> info **Petunjuk** `ObserveModule` juga mengekspor instance `AsyncLocalStorage` yang mendasarinya. `setAttribute()` dan `getAttribute()` adalah cara yang didukung untuk mengakses store; injeksikan instance tersebut secara langsung hanya jika Anda memerlukan sesuatu yang tidak diekspos oleh keduanya.

### NestJS CLS

Package [nestjs-cls](https://github.com/Papooch/nestjs-cls) menyediakan beberapa peningkatan pengalaman pengembang dibandingkan `AsyncLocalStorage` biasa (`CLS` adalah singkatan dari _continuation-local storage_). Package ini mengabstraksi implementasinya ke dalam `ClsModule` yang menawarkan berbagai cara untuk menginisialisasi `store` bagi berbagai transport (bukan hanya HTTP), serta dukungan pengetikan yang kuat.

Anda kemudian dapat mengakses store dengan `ClsService` yang dapat diinjeksi, atau mengabstraksikannya sepenuhnya dari logika bisnis dengan menggunakan [Proxy Provider](https://www.npmjs.com/package/nestjs-cls#proxy-providers).

> info **Catatan** `nestjs-cls` adalah package pihak ketiga dan tidak dikelola oleh tim inti NestJS. Harap laporkan masalah apa pun terkait library ini di [repository nestjs-cls](https://github.com/Papooch/nestjs-cls/issues).

#### Instalasi

Selain peer dependency pada package `@nestjs`, library ini hanya menggunakan API Node.js bawaan. Instal seperti package lainnya:

```bash
$ npm i nestjs-cls
```

#### Penggunaan

Anda dapat mengimplementasikan fungsionalitas yang serupa dengan [implementasi kustom](/recipes/async-local-storage#implementasi-kustom) di atas menggunakan `nestjs-cls`, sebagai berikut:

1. Impor `ClsModule` di root module.

```ts
@@filename(app.module)
@Module({
  imports: [
    // Register the ClsModule,
    ClsModule.forRoot({
      middleware: {
        // automatically mount the
        // ClsMiddleware for all routes
        mount: true,
        // and use the setup method to
        // provide default store values.
        setup: (cls, req) => {
          cls.set('userId', req.headers['x-user-id']);
        },
      },
    }),
  ],
  providers: [CatsService],
  controllers: [CatsController],
})
export class AppModule {}
```

2. Kemudian gunakan `ClsService` untuk mengakses nilai store.

```ts
@@filename(cats.service)
@Injectable()
export class CatsService {
  constructor(
    // We can inject the provided ClsService instance,
    private readonly cls: ClsService,
    private readonly catsRepository: CatsRepository,
  ) {}

  getCatForUser() {
    // and use the "get" method to retrieve any stored value.
    const userId = this.cls.get('userId');
    return this.catsRepository.getForUser(userId);
  }
}
@@switch
@Injectable()
@Dependencies(ClsService, CatsRepository)
export class CatsService {
  constructor(cls, catsRepository) {
    // We can inject the provided ClsService instance,
    this.cls = cls;
    this.catsRepository = catsRepository;
  }

  getCatForUser() {
    // and use the "get" method to retrieve any stored value.
    const userId = this.cls.get('userId');
    return this.catsRepository.getForUser(userId);
  }
}
```

3. Untuk mendapatkan pengetikan yang kuat bagi nilai store yang dikelola oleh `ClsService` (dan saran otomatis untuk key string), gunakan parameter tipe opsional `ClsService<MyClsStore>` saat menginjeksikannya.

```ts
export interface MyClsStore extends ClsStore {
  userId: number;
}
```

> info **Petunjuk** Anda juga dapat membiarkan package ini membuat request ID secara otomatis dan mengaksesnya nanti dengan `cls.getId()`, atau mendapatkan keseluruhan objek request menggunakan `cls.get(CLS_REQ)`.

#### Pengujian

Karena `ClsService` hanyalah provider lain yang dapat diinjeksi, Anda dapat melakukan mock sepenuhnya pada unit test.

Namun, dalam pengujian integrasi tertentu, Anda mungkin masih ingin menggunakan implementasi `ClsService` yang asli. Dalam kasus tersebut, bungkus bagian kode yang sadar konteks dengan pemanggilan `ClsService#run` atau `ClsService#runWith`:

```ts
describe('CatsService', () => {
  let service: CatsService
  let cls: ClsService
  const mockCatsRepository = createMock<CatsRepository>()

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      // Set up most of the testing module as we normally would.
      providers: [
        CatsService,
        {
          provide: CatsRepository,
          useValue: mockCatsRepository,
        }
      ],
      imports: [
        // Import the static version of ClsModule which only provides
        // the ClsService, but does not set up the store in any way.
        ClsModule
      ],
    }).compile()

    service = module.get(CatsService)

    // Also retrieve the ClsService for later use.
    cls = module.get(ClsService)
  })

  describe('getCatForUser', () => {
    it('retrieves cat based on user id', async () => {
      const expectedUserId = 42
      mockCatsRepository.getForUser.mockImplementationOnce(
        (id) => ({ userId: id })
      )

      // Wrap the test call in the `runWith` method
      // in which we can pass hand-crafted store values.
      const cat = await cls.runWith(
        { userId: expectedUserId },
        () => service.getCatForUser()
      )

      expect(cat.userId).toEqual(expectedUserId)
    })
  })
})
```

#### Informasi lebih lanjut

Kunjungi [halaman GitHub nestjs-cls](https://github.com/Papooch/nestjs-cls) untuk dokumentasi API lengkap dan lebih banyak contoh kode.
