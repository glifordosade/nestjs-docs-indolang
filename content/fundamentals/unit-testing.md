### Pengujian

Pengujian otomatis merupakan bagian penting dari setiap upaya pengembangan perangkat lunak yang serius. Otomatisasi memudahkan pengulangan pengujian individual maupun rangkaian pengujian secara cepat selama pengembangan, sehingga membantu memastikan rilis memenuhi target kualitas dan performa. Hal ini meningkatkan cakupan pengujian, memberikan umpan balik yang lebih cepat bagi pengembang, dan memastikan pengujian dijalankan pada titik-titik kritis dalam lifecycle pengembangan, seperti check-in ke source control, integrasi fitur, dan rilis versi.

Pengujian ini mencakup berbagai jenis, termasuk unit test, pengujian end-to-end (e2e), dan pengujian integrasi. Meskipun manfaatnya jelas, menyiapkannya bisa cukup merepotkan. Nest mendorong praktik terbaik pengembangan, termasuk pengujian yang efektif, dan menyertakan fitur-fitur berikut untuk membantu pengembang serta tim membangun dan mengotomatisasi pengujian. Nest:

- secara otomatis membuat kerangka (scaffold) unit test bawaan untuk komponen dan pengujian e2e untuk aplikasi
- menyediakan perkakas bawaan (seperti test runner yang membangun loader module/aplikasi yang terisolasi)
- menyediakan integrasi dengan [Vitest](https://vitest.dev/) dan [Supertest](https://github.com/visionmedia/supertest) sambil tetap agnostik terhadap alat pengujian
- menyediakan sistem dependency injection Nest di dalam lingkungan pengujian, sehingga Anda dapat melakukan mock pada komponen tanpa konfigurasi tambahan

Anda dapat menggunakan **testing framework** apa pun yang Anda sukai, karena Nest tidak memaksakan perkakas tertentu. Ganti elemen yang Anda perlukan (seperti test runner), dan Anda tetap memperoleh manfaat dari fasilitas pengujian siap pakai milik Nest.

> info **Petunjuk** Proyek yang baru dibuat menggunakan Vitest secara bawaan. API pengujian yang diekspos oleh Nest tidak bergantung pada runner tertentu, sehingga pola yang sama juga dapat bekerja dengan alat lain.

#### Instalasi

Untuk memulai, instal package yang diperlukan:

```bash
$ npm i --save-dev @nestjs/testing
```

#### Unit testing

Contoh berikut menguji dua class, `CatsController` dan `CatsService`, menggunakan [Vitest](https://vitest.dev/). Vitest berfungsi sebagai test runner sekaligus menyediakan fungsi assertion dan utilitas test-double untuk mocking, spying, dan stubbing. Pengujian dasar ini menginstansiasi class secara manual dan memeriksa bahwa controller serta service memenuhi kontrak API mereka.

```typescript
@@filename(cats.controller.spec)
import { vi } from 'vitest';
import { CatsController } from './cats.controller.js';
import { CatsService } from './cats.service.js';

describe('CatsController', () => {
  let catsController: CatsController;
  let catsService: CatsService;

  beforeEach(() => {
    catsService = new CatsService();
    catsController = new CatsController(catsService);
  });

  describe('findAll', () => {
    it('should return an array of cats', async () => {
      const result = ['test'];
      vi.spyOn(catsService, 'findAll').mockImplementation(() => result);

      expect(await catsController.findAll()).toBe(result);
    });
  });
});
@@switch
import { vi } from 'vitest';
import { CatsController } from './cats.controller.js';
import { CatsService } from './cats.service.js';

describe('CatsController', () => {
  let catsController;
  let catsService;

  beforeEach(() => {
    catsService = new CatsService();
    catsController = new CatsController(catsService);
  });

  describe('findAll', () => {
    it('should return an array of cats', async () => {
      const result = ['test'];
      vi.spyOn(catsService, 'findAll').mockImplementation(() => result);

      expect(await catsController.findAll()).toBe(result);
    });
  });
});
```

> info **Petunjuk** Simpan berkas pengujian Anda di dekat class yang diuji. Berkas pengujian sebaiknya memiliki akhiran `.spec` atau `.test`.

Karena contoh di atas sangat sederhana, pengujian tersebut tidak menguji sesuatu yang spesifik untuk Nest. Contoh tersebut bahkan tidak menggunakan dependency injection (melainkan meneruskan instance `CatsService` secara langsung ke `catsController`). Bentuk pengujian seperti ini, di mana Anda menginstansiasi sendiri class yang diuji, sering disebut **pengujian terisolasi**, karena tidak bergantung pada framework. Bagian-bagian berikut memperkenalkan kemampuan yang lebih lanjut untuk membantu Anda menguji aplikasi yang memanfaatkan fitur Nest secara lebih luas.

#### Utilitas pengujian

Package `@nestjs/testing` menyediakan serangkaian utilitas untuk proses pengujian yang lebih andal. Mari kita tulis ulang contoh sebelumnya menggunakan class bawaan `Test`:

```typescript
@@filename(cats.controller.spec)
import { vi } from 'vitest';
import { Test } from '@nestjs/testing';
import { CatsController } from './cats.controller.js';
import { CatsService } from './cats.service.js';

describe('CatsController', () => {
  let catsController: CatsController;
  let catsService: CatsService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
        controllers: [CatsController],
        providers: [CatsService],
      }).compile();

    catsService = moduleRef.get(CatsService);
    catsController = moduleRef.get(CatsController);
  });

  describe('findAll', () => {
    it('should return an array of cats', async () => {
      const result = ['test'];
      vi.spyOn(catsService, 'findAll').mockImplementation(() => result);

      expect(await catsController.findAll()).toBe(result);
    });
  });
});
@@switch
import { vi } from 'vitest';
import { Test } from '@nestjs/testing';
import { CatsController } from './cats.controller.js';
import { CatsService } from './cats.service.js';

describe('CatsController', () => {
  let catsController;
  let catsService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
        controllers: [CatsController],
        providers: [CatsService],
      }).compile();

    catsService = moduleRef.get(CatsService);
    catsController = moduleRef.get(CatsController);
  });

  describe('findAll', () => {
    it('should return an array of cats', async () => {
      const result = ['test'];
      vi.spyOn(catsService, 'findAll').mockImplementation(() => result);

      expect(await catsController.findAll()).toBe(result);
    });
  });
});
```

Class `Test` menyediakan konteks eksekusi aplikasi yang pada dasarnya melakukan mock terhadap seluruh runtime Nest, namun memberi Anda hook untuk mengelola instance class, termasuk melakukan mocking dan overriding. Method `createTestingModule()` menerima objek metadata module sebagai argumennya (objek yang sama yang Anda teruskan ke decorator `@Module()`) dan mengembalikan instance `TestingModuleBuilder`, yang selanjutnya menyediakan beberapa method. Untuk unit test, method yang penting adalah `compile()`. Method ini melakukan bootstrap sebuah module beserta dependensinya (mirip dengan cara aplikasi di-bootstrap pada berkas `main.ts` konvensional menggunakan `NestFactory.create()`), dan mengembalikan `TestingModule` yang siap untuk diuji.

> info **Petunjuk** Method `compile()` bersifat **asinkron**, sehingga Anda harus menunggunya dengan await. Setelah module dikompilasi, Anda dapat mengambil instance **statis** apa pun yang dideklarasikannya (controller dan provider) menggunakan method `get()`.

`TestingModule` mengekspos API resolusi instance yang sama dengan class [referensi module](/fundamentals/module-ref), termasuk kemampuan untuk meresolusi provider dengan scope (transient atau request-scoped) secara dinamis. Gunakan method `resolve()` untuk hal ini (method `get()` hanya dapat mengambil instance statis).

```typescript
const moduleRef = await Test.createTestingModule({
  controllers: [CatsController],
  providers: [CatsService],
}).compile();

catsService = await moduleRef.resolve(CatsService);
```

> warning **Peringatan** Method `resolve()` mengembalikan instance unik dari provider dari **sub-pohon container DI** miliknya sendiri. Setiap sub-pohon memiliki pengenal konteks yang unik. Jika Anda memanggil method ini lebih dari sekali dan membandingkan referensi instance-nya, Anda akan melihat bahwa keduanya tidak sama.

> info **Petunjuk** Pelajari lebih lanjut fitur-fiturnya pada bab [referensi module](/fundamentals/module-ref).

Alih-alih menggunakan versi produksi dari sebuah provider, Anda dapat menimpanya dengan [custom provider](/fundamentals/custom-providers) untuk keperluan pengujian. Sebagai contoh, Anda dapat melakukan mock pada service database alih-alih terhubung ke database sungguhan. Override dibahas pada bagian [pengujian end-to-end](/fundamentals/testing#end-to-end-testing), tetapi juga tersedia untuk unit test.

<app-banner-courses></app-banner-courses>

#### Mocking otomatis

Nest juga memungkinkan Anda mendefinisikan mock factory untuk diterapkan ke semua dependensi Anda yang belum tersedia. Ini berguna ketika sebuah class memiliki banyak dependensi dan melakukan mock pada semuanya akan memakan banyak waktu dan pengaturan. Untuk menggunakan fitur ini, rangkai method `useMocker()` ke `createTestingModule()`, dengan meneruskan sebuah factory untuk mock dependensi Anda. Factory tersebut menerima sebuah token opsional (token apa pun yang valid untuk provider Nest) dan mengembalikan implementasi mock. Contoh di bawah ini membuat mock khusus untuk `CatsService` menggunakan `vi.fn()`.

```typescript
import { vi } from 'vitest';

describe('CatsController', () => {
  let controller: CatsController;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [CatsController],
    })
      .useMocker((token) => {
        const results = ['test1', 'test2'];
        if (token === CatsService) {
          return { findAll: vi.fn().mockResolvedValue(results) };
        }
      })
      .compile();

    controller = moduleRef.get(CatsController);
  });
});
```

Anda dapat mengambil mock ini dari testing container seperti halnya provider kustom, misalnya, `moduleRef.get(CatsService)`.

> info **Petunjuk** Anda juga dapat meneruskan helper mock factory yang dapat digunakan ulang langsung ke `useMocker()` saat Anda ingin berbagi test double di berbagai suite pengujian.

> info **Petunjuk** Provider `REQUEST` dan `INQUIRER` tidak dapat di-mock secara otomatis, karena keduanya sudah didefinisikan sebelumnya dalam konteks. Namun, Anda dapat _menimpa_ keduanya menggunakan sintaks provider kustom atau method `overrideProvider()`.

#### Pengujian end-to-end

Berbeda dengan unit testing yang berfokus pada module dan class individual, pengujian end-to-end (e2e) mencakup interaksi antar-class dan antar-module pada tingkat yang lebih agregat, lebih dekat dengan jenis interaksi yang dilakukan pengguna akhir dengan sistem produksi. Seiring berkembangnya aplikasi, menjadi sulit untuk menguji perilaku end-to-end dari setiap endpoint API secara manual. Pengujian end-to-end otomatis membantu memastikan bahwa perilaku keseluruhan sistem sudah benar dan memenuhi kebutuhan proyek. Pengujian e2e menggunakan konfigurasi yang mirip dengan yang dibahas pada **unit testing**. Selain itu, Nest memudahkan penggunaan library [Supertest](https://github.com/visionmedia/supertest) untuk menyimulasikan request HTTP.

```typescript
@@filename(cats.e2e-spec)
import request from 'supertest';
import { Test } from '@nestjs/testing';
import { CatsModule } from '../../src/cats/cats.module.js';
import { CatsService } from '../../src/cats/cats.service.js';
import { INestApplication } from '@nestjs/common';

describe('Cats', () => {
  let app: INestApplication;
  let catsService = { findAll: () => ['test'] };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [CatsModule],
    })
      .overrideProvider(CatsService)
      .useValue(catsService)
      .compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  it(`/GET cats`, () => {
    return request(app.getHttpServer())
      .get('/cats')
      .expect(200)
      .expect({
        data: catsService.findAll(),
      });
  });

  afterAll(async () => {
    await app.close();
  });
});
@@switch
import request from 'supertest';
import { Test } from '@nestjs/testing';
import { CatsModule } from '../../src/cats/cats.module.js';
import { CatsService } from '../../src/cats/cats.service.js';

describe('Cats', () => {
  let app;
  let catsService = { findAll: () => ['test'] };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [CatsModule],
    })
      .overrideProvider(CatsService)
      .useValue(catsService)
      .compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  it(`/GET cats`, () => {
    return request(app.getHttpServer())
      .get('/cats')
      .expect(200)
      .expect({
        data: catsService.findAll(),
      });
  });

  afterAll(async () => {
    await app.close();
  });
});
```

> info **Petunjuk** Jika aplikasi Anda berjalan di [adapter Node](/http/performance#node-adapter), teruskan juga instance `NodeAdapter` ke `createNestApplication()`. Tanpa adapter, testing module akan membuat aplikasi Express, sehingga pengujian tidak berjalan pada adapter yang digunakan aplikasi Anda, dan pengujian akan gagal jika package `@nestjs/platform-express` tidak terpasang:
>
> ```ts
> app = moduleRef.createNestApplication<NestNodeApplication>(new NodeAdapter());
> ```
>
> Adapter Node memiliki method `app.inject()` yang sama seperti adapter Fastify yang ditunjukkan di bawah ini, sehingga pengujian dapat mengirim request tanpa server yang sedang mendengarkan (listening).

> info **Petunjuk** Jika Anda menggunakan [Fastify](/http/performance#fastify-adapter) sebagai adapter HTTP Anda, ini memerlukan konfigurasi yang sedikit berbeda dan memiliki kemampuan pengujian bawaan:
>
> ```ts
> let app: NestFastifyApplication;
>
> beforeAll(async () => {
>   app = moduleRef.createNestApplication<NestFastifyApplication>(
>     new FastifyAdapter(),
>   );
>
>   await app.init();
>   await app.getHttpAdapter().getInstance().ready();
> });
>
> it(`/GET cats`, () => {
>   return app
>     .inject({
>       method: 'GET',
>       url: '/cats',
>     })
>     .then((result) => {
>       expect(result.statusCode).toEqual(200);
>       expect(result.payload).toEqual(/* expectedPayload */);
>     });
> });
>
> afterAll(async () => {
>   await app.close();
> });
> ```

Contoh ini dikembangkan dari konsep yang dijelaskan sebelumnya. Selain method `compile()`, contoh ini menggunakan method `createNestApplication()` untuk membuat instance lingkungan runtime Nest yang lengkap.

Satu catatan penting: saat aplikasi Anda dikompilasi dengan method `compile()`, `HttpAdapterHost#httpAdapter` masih bernilai undefined, karena belum ada adapter HTTP atau server yang dibuat selama fase kompilasi. Jika pengujian Anda memerlukan `httpAdapter`, gunakan method `createNestApplication()` untuk membuat instance aplikasi, atau lakukan refaktor pada proyek Anda untuk menghindari dependensi ini saat dependency graph sedang diinisialisasi.

Mari kita uraikan contoh tersebut.

Pengujian menyimpan referensi ke aplikasi yang sedang berjalan dalam variabel `app`, sehingga dapat menggunakannya untuk menyimulasikan request HTTP.

Request HTTP disimulasikan dengan fungsi `request()` dari Supertest. Untuk mengarahkan request ini ke aplikasi Nest yang sedang berjalan, pengujian meneruskan referensi listener HTTP yang mendasari Nest (yang pada gilirannya mungkin disediakan oleh platform Express) ke `request()`. Oleh karena itu, digunakan konstruksi `request(app.getHttpServer())`. Pemanggilan `request()` mengembalikan server HTTP yang dibungkus (wrapped), terhubung ke aplikasi Nest, yang menyediakan method untuk menyimulasikan request HTTP yang sebenarnya. Misalnya, `request(...).get('/cats')` memulai request ke aplikasi Nest yang identik dengan request HTTP `GET /cats` yang **sebenarnya** masuk melalui jaringan.

Contoh ini juga menyediakan implementasi alternatif (test-double) dari `CatsService` yang mengembalikan nilai hard-coded yang dapat diperiksa oleh pengujian. Gunakan `overrideProvider()` untuk menyediakan implementasi alternatif tersebut. Serupa dengan itu, Nest menyediakan method `overrideModule()`, `overrideGuard()`, `overrideInterceptor()`, `overrideFilter()`, dan `overridePipe()` untuk menimpa module, guard, interceptor, filter, dan pipe secara berurutan.

Setiap method override (kecuali `overrideModule()`) mengembalikan sebuah objek dengan tiga method yang mencerminkan apa yang dijelaskan untuk [provider kustom](/fundamentals/custom-providers):

- `useClass`: Anda menyediakan sebuah class yang dibuat instance-nya untuk menyediakan instance yang menimpa objek tersebut (provider, guard, dll.).
- `useValue`: Anda menyediakan sebuah instance yang menimpa objek tersebut.
- `useFactory`: Anda menyediakan sebuah objek dengan fungsi `factory` yang mengembalikan instance yang menimpa objek tersebut, dan array `inject` opsional yang berisi daftar provider untuk diteruskan ke fungsi tersebut.

Di sisi lain, `overrideModule()` mengembalikan sebuah objek dengan method `useModule()`, yang Anda gunakan untuk menyediakan module yang menimpa module aslinya:

```typescript
const moduleRef = await Test.createTestingModule({
  imports: [AppModule],
})
  .overrideModule(CatsModule)
  .useModule(AlternateCatsModule)
  .compile();
```

Module dicocokkan berdasarkan **referensi**, jadi saat menimpa [dynamic module](/fundamentals/dynamic-modules), teruskan ke `overrideModule()` objek yang sama yang merepresentasikan dynamic module terdaftar dalam aplikasi. Memanggil kembali method factory milik module akan menghasilkan objek yang berbeda, dan override tersebut tidak akan memberikan efek secara diam-diam:

```typescript
export const dynamicCatsModule = CatsModule.register({ folder: './cats' });

@Module({
  imports: [dynamicCatsModule],
})
export class AppModule {}
```

```typescript
const moduleRef = await Test.createTestingModule({
  imports: [AppModule],
})
  .overrideModule(dynamicCatsModule)
  .useModule(AlternateCatsModule)
  .compile();
```

Masing-masing method ini pada gilirannya mengembalikan instance `TestingModuleBuilder`, sehingga Anda dapat merangkainya dengan method lain dalam [gaya fluent](https://en.wikipedia.org/wiki/Fluent_interface). Panggil `compile()` di akhir rangkaian agar Nest membuat instance dan menginisialisasi module tersebut.

Anda mungkin juga ingin menyediakan logger kustom saat pengujian berjalan (misalnya, pada server CI). Gunakan method `setLogger()` dan teruskan sebuah objek yang memenuhi interface `LoggerService` untuk memberi tahu `TestingModuleBuilder` cara melakukan logging selama pengujian (secara default, hanya log "error" yang ditulis ke konsol). Untuk melakukan assertion terhadap apa yang dicatat ke log, gunakan [`CapturingLogger`](/fundamentals/testing#asserting-on-logs).

Module yang telah dikompilasi memiliki beberapa method berguna, seperti yang dijelaskan pada tabel berikut:

<table>
  <tr>
    <td>
      <code>createNestApplication()</code>
    </td>
    <td>
      Membuat dan mengembalikan aplikasi Nest (instance <code>INestApplication</code>) berdasarkan module yang diberikan.
      Perhatikan bahwa Anda harus menginisialisasi aplikasi secara manual menggunakan method <code>init()</code>.
    </td>
  </tr>
  <tr>
    <td>
      <code>createNestMicroservice()</code>
    </td>
    <td>
      Membuat dan mengembalikan microservice Nest (instance <code>INestMicroservice</code>) berdasarkan module yang diberikan.
    </td>
  </tr>
  <tr>
    <td>
      <code>get()</code>
    </td>
    <td>
      Mengambil instance statis dari controller atau provider (termasuk guard, filter, dll.) yang tersedia dalam konteks aplikasi. Bekerja seperti method yang sama dari class <a href="/fundamentals/module-ref">module reference</a>.
    </td>
  </tr>
  <tr>
     <td>
      <code>resolve()</code>
    </td>
    <td>
      Mengambil instance berlingkup (scoped instance) yang dibuat secara dinamis (request atau transient) dari controller atau provider (termasuk guard, filter, dll.) yang tersedia dalam konteks aplikasi. Bekerja seperti method yang sama dari class <a href="/fundamentals/module-ref">module reference</a>.
    </td>
  </tr>
  <tr>
    <td>
      <code>select()</code>
    </td>
    <td>
      Menavigasi dependency graph milik module; dapat digunakan untuk mengambil instance tertentu dari module yang dipilih (digunakan bersama dengan mode ketat (<code>strict: true</code>) pada method <code>get()</code>).
    </td>
  </tr>
</table>

> info **Petunjuk** Simpan file pengujian e2e Anda di dalam direktori `test`. File pengujian harus memiliki akhiran `.e2e-spec`.

#### Menguji microservice

Untuk menguji routing pesan sekaligus handler-nya, jalankan microservice dengan `createNestMicroservice()` dan kirim request yang sebenarnya melalui transport-nya. Berbeda dengan memanggil method controller secara langsung, cara ini menguji pemetaan dari pola pesan ke controller.

Contoh ini menggunakan transport TCP bawaan dari `@nestjs/microservices`, sehingga tidak memerlukan broker eksternal. Atur port server ke `0` agar sistem operasi memilih port yang tersedia, lalu baca port tersebut dari server TCP setelah `listen()` selesai (resolve).

```typescript
@@filename(math.e2e-spec)
import { Controller } from '@nestjs/common';
import {
  ClientProxyFactory,
  MessagePattern,
  Transport,
} from '@nestjs/microservices';
import { Test } from '@nestjs/testing';
import type { AddressInfo, Server } from 'node:net';
import { firstValueFrom } from 'rxjs';

@Controller()
class MathController {
  @MessagePattern('sum')
  sum(values: number[]) {
    return values.reduce((total, value) => total + value, 0);
  }
}

it('routes a TCP message to the sum handler', async () => {
  const moduleRef = await Test.createTestingModule({
    controllers: [MathController],
  }).compile();
  const app = moduleRef.createNestMicroservice({
    transport: Transport.TCP,
    options: { port: 0 },
  });
  await app.listen();

  const { port } = app.unwrap<Server>().address() as AddressInfo;
  const client = ClientProxyFactory.create({
    transport: Transport.TCP,
    options: { port },
  });
  expect(await firstValueFrom(client.send('sum', [2, 3]))).toBe(5);

  await client.close();
  await app.close();
});
```

#### Memeriksa log dengan assertion

Untuk memeriksa apa yang dicatat oleh kode Anda, teruskan `CapturingLogger` (dieksport dari `@nestjs/testing`) ke `setLogger()`. Ini merekam setiap pemanggilan log, baik dari framework maupun dari setiap instance `Logger`, sebagai data terstruktur alih-alih mencetaknya:

```typescript
import { CapturingLogger, Test } from '@nestjs/testing';

const logger = new CapturingLogger();
const moduleRef = await Test.createTestingModule({
  providers: [PaymentsService],
})
  .setLogger(logger)
  .compile();

await moduleRef.get(PaymentsService).charge(order);

logger.assertLogged({ level: 'warn', context: 'PaymentsService', message: /retrying/ });
logger.assertNotLogged({ level: 'error' });
```

`assertLogged()` mengembalikan entri pertama yang cocok, dan `assertNotLogged()` melempar error jika ada entri yang cocok. Keduanya melempar `Error` biasa yang mencantumkan entri-entri tersebut (yang tertangkap untuk `assertLogged()`, yang cocok untuk `assertNotLogged()`), sehingga bekerja dengan test runner apa pun. Untuk melakukan query entri sendiri, gunakan `entries`, `find()` dan `filter()`, dan panggil `clear()` untuk mengatur ulang logger di antara pengujian.

Sebuah matcher dapat berupa fungsi predikat atau objek yang semua kriterianya harus cocok:

- `level`: level log.
- `context`: sebuah string cocok jika sama persis dengan context, sebuah `RegExp` diuji terhadapnya.
- `message`: sebuah string cocok jika pesan mengandungnya, sebuah `RegExp` diuji terhadapnya. Hanya pesan bertipe string yang cocok (sebuah `Error` yang dicatat sebagai pesan ikut dihitung melalui pesannya).
- `params`: cocok jika setiap kunci yang tercantum sama secara mendalam (deeply equal) dengan kunci pada objek yang diteruskan ke logger.

Setiap entri memiliki `level`, `message`, `context`, `params`, `error` yang diteruskan ke pemanggilan (jika ada), `stack`, dan `args` mentah.

Logger menangkap setiap level, terlepas dari variabel environment `NEST_LOG_LEVEL`. Untuk menangkap lebih sedikit, atur opsi `logLevels`. Untuk tetap mencetak log saat men-debug pengujian, teruskan `print: true`; opsi `ConsoleLogger` lainnya (seperti `json`) kemudian akan berlaku pada output tersebut.

> info **Petunjuk** Anda juga dapat memasang logger dengan `app.useLogger(logger)`. Dalam hal tersebut, log yang ditulis sebelum pemanggilan (misalnya, oleh `InstanceLoader` selama `compile()`) tidak akan tertangkap.

#### Menimpa enhancer yang terdaftar secara global

Jika Anda memiliki guard (atau pipe, interceptor, atau filter) yang terdaftar secara global, Anda perlu melakukan beberapa langkah tambahan untuk menimpa enhancer tersebut. Sebagai pengingat, pendaftaran aslinya terlihat seperti ini:

```typescript
providers: [
  {
    provide: APP_GUARD,
    useClass: JwtAuthGuard,
  },
],
```

Ini mendaftarkan guard sebagai provider "multi" melalui token `APP_*`. Agar dapat mengganti `JwtAuthGuard` di sini, pendaftaran perlu menggunakan provider yang sudah ada pada slot ini:

```typescript
providers: [
  {
    provide: APP_GUARD,
    useExisting: JwtAuthGuard,
    // ^^^^^^^^ notice the use of 'useExisting' instead of 'useClass'
  },
  JwtAuthGuard,
],
```

> info **Petunjuk** Ubah `useClass` menjadi `useExisting` untuk merujuk ke provider yang terdaftar alih-alih meminta Nest membuat instance-nya di balik token.

`JwtAuthGuard` kini terlihat oleh Nest sebagai provider biasa yang dapat ditimpa saat membuat `TestingModule`:

```typescript
const moduleRef = await Test.createTestingModule({
  imports: [AppModule],
})
  .overrideProvider(JwtAuthGuard)
  .useClass(MockAuthGuard)
  .compile();
```

Semua pengujian Anda sekarang menggunakan `MockAuthGuard` pada setiap request.

#### Menguji instance request-scoped

Provider [request-scoped](/fundamentals/injection-scopes) dibuat secara unik untuk setiap **request** yang masuk, dan instance tersebut akan dihapus oleh garbage collector setelah request selesai diproses. Hal ini menimbulkan masalah karena Anda tidak dapat mengakses sub-tree dependency injection yang dibuat khusus untuk request yang sedang diuji.

Seperti yang ditunjukkan pada bagian di atas, method `resolve()` mengambil class yang di-instantiate secara dinamis. Selain itu, seperti yang dijelaskan dalam [me-resolve scoped provider](/fundamentals/module-ref#resolving-scoped-providers), Anda dapat meneruskan context identifier unik untuk mengontrol lifecycle sub-tree DI container. Anda dapat menggabungkan keduanya dalam konteks pengujian.

Strateginya adalah membuat context identifier terlebih dahulu dan memaksa Nest menggunakan ID tersebut untuk membuat sub-tree bagi semua request yang masuk. Dengan cara ini, Anda dapat mengambil instance yang dibuat untuk request yang sedang diuji.

Untuk melakukannya, gunakan `vi.spyOn()` pada `ContextIdFactory`:

```typescript
const contextId = ContextIdFactory.create();
vi
  .spyOn(ContextIdFactory, 'getByRequest')
  .mockImplementation(() => contextId);
```

Anda sekarang dapat menggunakan `contextId` untuk mengakses satu sub-tree DI container yang dihasilkan untuk setiap request berikutnya.

```typescript
catsService = await moduleRef.resolve(CatsService, contextId);
```
