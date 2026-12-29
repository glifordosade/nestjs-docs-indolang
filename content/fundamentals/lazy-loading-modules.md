### Lazy loading module

Secara default, module dimuat secara eager (eagerly loaded): begitu aplikasi dimuat, semua module juga ikut dimuat, terlepas dari apakah module tersebut langsung dibutuhkan atau tidak. Hal ini tidak masalah untuk sebagian besar aplikasi, tetapi dapat menjadi hambatan bagi aplikasi dan worker yang berjalan di **lingkungan serverless**, di mana latensi startup ("cold start") sangat krusial.

Lazy loading dapat mengurangi waktu bootstrap dengan hanya memuat module yang dibutuhkan oleh pemanggilan fungsi serverless tertentu. Anda juga dapat memuat module lain secara async setelah fungsi serverless tersebut "warm", untuk lebih mempercepat waktu bootstrap pada pemanggilan berikutnya (deferred module registration).

> info **Petunjuk** Jika Anda familier dengan framework **[Angular](https://angular.dev/)**, Anda mungkin pernah mendengar istilah "[lazy-loading module](https://angular.dev/guide/ngmodules/lazy-loading#lazy-loading-basics)" sebelumnya. Teknik ini **berbeda secara fungsional** di Nest, jadi anggap saja sebagai fitur yang sepenuhnya berbeda yang kebetulan memiliki nama serupa.

> warning **Peringatan** [Method lifecycle hook](/fundamentals/lifecycle-events) tidak dipanggil pada module dan service yang dimuat secara lazy.

#### Memulai

Untuk memuat module sesuai kebutuhan (on demand), Nest menyediakan class `LazyModuleLoader`, yang Anda inject ke dalam sebuah class seperti dependency lainnya:

```typescript
@@filename(cats.service)
@Injectable()
export class CatsService {
  constructor(private lazyModuleLoader: LazyModuleLoader) {}
}
@@switch
@Injectable()
@Dependencies(LazyModuleLoader)
export class CatsService {
  constructor(lazyModuleLoader) {
    this.lazyModuleLoader = lazyModuleLoader;
  }
}
```

> info **Petunjuk** Class `LazyModuleLoader` diimpor dari package `@nestjs/core`.

Sebagai alternatif, Anda dapat memperoleh referensi ke provider `LazyModuleLoader` dari dalam berkas bootstrap aplikasi Anda (`main.ts`):

```typescript
// "app" represents a Nest application instance
const lazyModuleLoader = app.get(LazyModuleLoader);
```

Dengan ini, Anda dapat memuat module apa pun menggunakan konstruksi berikut:

```typescript
const { LazyModule } = await import('./lazy.module.js');
const moduleRef = await this.lazyModuleLoader.load(() => LazyModule);
```

> info **Petunjuk** Module yang dimuat secara lazy akan di-**cache** pada pemanggilan method `LazyModuleLoader#load` pertama. Oleh karena itu, setiap upaya berikutnya untuk memuat `LazyModule` menjadi **sangat cepat** dan mengembalikan instance yang telah di-cache alih-alih memuat ulang module tersebut.
>
> ```bash
> Load "LazyModule" attempt: 1
> time: 2.379ms
> Load "LazyModule" attempt: 2
> time: 0.294ms
> Load "LazyModule" attempt: 3
> time: 0.303ms
> ```
>
> Selain itu, module yang dimuat secara lazy berbagi module graph yang sama dengan module yang dimuat secara eager saat bootstrap aplikasi, serta module lazy lainnya yang didaftarkan kemudian di aplikasi Anda.

Di sini, `lazy.module.ts` adalah berkas TypeScript yang mengekspor **module Nest biasa** (tidak diperlukan perubahan tambahan).

Method `LazyModuleLoader#load` mengembalikan [referensi module](/fundamentals/module-ref) (dari `LazyModule`), yang memungkinkan Anda menavigasi daftar internal provider dan memperoleh referensi ke provider mana pun dengan menggunakan injection token-nya sebagai kunci pencarian.

> info **Petunjuk** Method `load()` menerima argumen kedua opsional, yaitu objek opsi. Atur property `logger` ke `false` untuk menyembunyikan log yang dihasilkan Nest saat memuat module.

Sebagai contoh, misalkan kita memiliki `LazyModule` dengan definisi berikut:

```typescript
@Module({
  providers: [LazyService],
  exports: [LazyService],
})
export class LazyModule {}
```

> info **Petunjuk** Module yang dimuat secara lazy tidak dapat didaftarkan sebagai **module global**, karena didaftarkan secara lazy sesuai kebutuhan (on demand) setelah semua module yang terdaftar secara statis diinstansiasi. Begitu pula, **global enhancer** yang terdaftar (guard, interceptor, dll.) **tidak akan bekerja** dengan semestinya.

Dengan ini, kita dapat memperoleh referensi ke provider `LazyService`:

```typescript
const { LazyModule } = await import('./lazy.module.js');
const moduleRef = await this.lazyModuleLoader.load(() => LazyModule);

const { LazyService } = await import('./lazy.service.js');
const lazyService = moduleRef.get(LazyService);
```

> warning **Peringatan** Jika Anda menggunakan **webpack**, perbarui berkas `tsconfig.json` Anda: atur `compilerOptions.module` ke `"esnext"` dan tambahkan property `compilerOptions.moduleResolution` dengan nilai `"node"`:
>
> ```json
> {
>   "compilerOptions": {
>     "module": "esnext",
>     "moduleResolution": "node",
>     ...
>   }
> }
> ```
>
> Dengan opsi ini diatur, Anda dapat menggunakan fitur [code splitting](https://webpack.js.org/guides/code-splitting/) dari webpack.

#### Lazy loading controller, gateway, dan resolver

Karena controller (atau resolver, dalam aplikasi GraphQL) di Nest merepresentasikan kumpulan route, path, atau topik (atau query dan mutasi), Anda **tidak dapat melakukan lazy loading** terhadapnya menggunakan class `LazyModuleLoader`.

> error **Peringatan** Controller, [resolver](/graphql/resolvers), dan [gateway](/websockets/gateways) yang didaftarkan di dalam module yang dimuat secara lazy tidak akan berperilaku sebagaimana mestinya. Begitu pula, Anda tidak dapat mendaftarkan middleware (dengan mengimplementasikan method `configure()` dari interface `NestModule` bersama `MiddlewareConsumer`) sesuai kebutuhan (on demand).

Sebagai contoh, misalkan Anda sedang membangun REST API (aplikasi HTTP) dengan Fastify di balik layar (menggunakan package `@nestjs/platform-fastify`). Fastify tidak mengizinkan Anda mendaftarkan route setelah aplikasi siap dan mulai mendengarkan (listening). Jadi meskipun Nest menganalisis pemetaan route yang didaftarkan pada controller di module tersebut, route yang dimuat secara lazy tidak akan dapat diakses, karena tidak ada cara untuk mendaftarkannya saat runtime.

Begitu pula, beberapa strategi transport yang disediakan oleh package `@nestjs/microservices` (termasuk Kafka, gRPC, dan RabbitMQ) harus berlangganan (subscribe) ke topik atau saluran tertentu sebelum koneksi dibuat. Setelah aplikasi Anda mulai mendengarkan pesan, framework tidak dapat berlangganan ke topik baru.

Terakhir, package `@nestjs/graphql`, dengan pendekatan code first yang diaktifkan, menghasilkan GraphQL schema secara langsung (on the fly) berdasarkan metadata. Hal ini mengharuskan semua class dimuat terlebih dahulu; jika tidak, ia tidak dapat membuat schema yang valid.

#### Kasus penggunaan umum

Module yang dimuat secara lazy paling umum digunakan ketika worker, cron job, lambda atau fungsi serverless lainnya, atau webhook harus memicu service berbeda (logika berbeda) berdasarkan argumen input-nya (route path, tanggal, parameter query, dll.). Lazy loading module kurang masuk akal untuk aplikasi monolitik, di mana waktu startup sebagian besar tidak relevan.
