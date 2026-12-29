### Caching

Caching adalah **teknik** yang sederhana dan efektif untuk meningkatkan performa aplikasi Anda. Cache berperan sebagai lapisan penyimpanan sementara yang menyediakan akses cepat ke data yang sering digunakan, sehingga Anda tidak perlu mengambil atau menghitung informasi yang sama berulang kali. Hasilnya adalah waktu response yang lebih cepat dan efisiensi keseluruhan yang lebih baik.

#### Instalasi

Untuk mulai menggunakan caching di Nest, instal package `@nestjs/cache-manager` bersama dengan package `cache-manager`:

```bash
$ npm install @nestjs/cache-manager cache-manager
```

Secara default, semuanya disimpan di memori. Karena `cache-manager` menggunakan [Keyv](https://keyv.org/docs/) di balik layar, Anda dapat beralih ke solusi penyimpanan lain, seperti Redis, dengan menginstal package yang sesuai. Lihat [Menggunakan store Cache alternatif](/data/caching#menggunakan-store-cache-alternatif) di bawah ini.

#### Cache dalam memori

Untuk mengaktifkan caching di aplikasi Anda, impor `CacheModule` dan konfigurasikan menggunakan method `register()`:

```typescript
import { Module } from '@nestjs/common';
import { CacheModule } from '@nestjs/cache-manager';
import { AppController } from './app.controller.js';

@Module({
  imports: [CacheModule.register()],
  controllers: [AppController],
})
export class AppModule {}
```

Pengaturan ini menginisialisasi caching dalam memori dengan pengaturan default, sehingga Anda dapat langsung mulai melakukan cache pada data.

#### Berinteraksi dengan store Cache

Untuk berinteraksi dengan instance cache manager, inject ke dalam class Anda menggunakan token `CACHE_MANAGER`, seperti berikut:

```typescript
constructor(@Inject(CACHE_MANAGER) private cacheManager: Cache) {}
```

> info **Petunjuk** Class `Cache` dan token `CACHE_MANAGER` keduanya diimpor dari package `@nestjs/cache-manager`.

Gunakan method `get()` dari instance `Cache` (dari package `cache-manager`) untuk mengambil item dari cache. Jika item tidak ada di dalam cache, `get()` mengembalikan `undefined` (`cache-manager` v6 sebelumnya mengembalikan `null`). Perlakukan keduanya sebagai cache miss saat melakukan migrasi.

```typescript
const value = await this.cacheManager.get('key');
```

Untuk menambahkan item ke cache, gunakan method `set()`:

```typescript
await this.cacheManager.set('key', 'value');
```

> warning **Catatan** Store dalam memori default menyimpan referensi ke nilai alih-alih salinannya: `get()` mengembalikan objek yang sama dengan yang diteruskan ke `set()`, sehingga mengubah objek tersebut setelahnya juga mengubah entri yang di-cache. Perlakukan nilai yang di-cache sebagai read-only, atau salin nilainya sebelum mengubahnya. Store Keyv pada [Menggunakan store Cache alternatif](/data/caching#menggunakan-store-cache-alternatif) melakukan serialisasi nilai ke JSON, sehingga instance class kembali sebagai objek biasa dan objek `Date` kembali sebagai string.

Anda dapat menentukan TTL (waktu kedaluwarsa dalam milidetik) untuk key tertentu, seperti berikut:

```typescript
await this.cacheManager.set('key', 'value', 1000);
```

Di sini, item cache kedaluwarsa setelah satu detik.

Untuk menyimpan item yang tidak pernah kedaluwarsa, teruskan TTL sebesar `0`:

```typescript
await this.cacheManager.set('key', 'value', 0);
```

Untuk menghapus item dari cache, gunakan method `del()`:

```typescript
await this.cacheManager.del('key');
```

Untuk menghapus seluruh cache, gunakan method `clear()`:

```typescript
await this.cacheManager.clear();
```

#### Auto-caching response

> warning **Peringatan** Di aplikasi [GraphQL](/graphql/quick-start), interceptor dieksekusi secara terpisah untuk setiap field resolver. Akibatnya, `CacheModule` (yang menggunakan interceptor untuk melakukan cache pada response) tidak berfungsi dengan semestinya di sana.

Untuk melakukan cache pada response secara otomatis, ikat `CacheInterceptor` di tempat Anda ingin melakukan cache pada data:

```typescript
@Controller()
@UseInterceptors(CacheInterceptor)
export class AppController {
  @Get()
  findAll(): string[] {
    return [];
  }
}
```

> warning **Peringatan** Secara default, hanya endpoint `GET` yang di-cache (`@CacheKey()` eksplisit pada route handler akan melewati pemeriksaan ini). Selain itu, route HTTP yang meng-inject objek response asli (`@Res()`) tidak dapat menggunakan `CacheInterceptor`. Lihat [pemetaan response](/interceptors#pemetaan-response) untuk detail lebih lanjut.

Untuk mengurangi boilerplate, Anda dapat mengikat `CacheInterceptor` ke semua endpoint secara global:

```typescript
import { Module } from '@nestjs/common';
import { CacheModule, CacheInterceptor } from '@nestjs/cache-manager';
import { AppController } from './app.controller.js';
import { APP_INTERCEPTOR } from '@nestjs/core';

@Module({
  imports: [CacheModule.register()],
  controllers: [AppController],
  providers: [
    {
      provide: APP_INTERCEPTOR,
      useClass: CacheInterceptor,
    },
  ],
})
export class AppModule {}
```

#### Time-to-live (TTL)

Secara default, `ttl` tidak ditetapkan, sehingga entri cache tidak pernah kedaluwarsa (sama dengan menetapkannya ke `0`). Untuk menentukan [TTL](https://en.wikipedia.org/wiki/Time_to_live) kustom, teruskan opsi `ttl` ke method `register()`:

```typescript
CacheModule.register({
  ttl: 5000, // milliseconds
});
```

#### Menggunakan module secara global

Untuk menggunakan `CacheModule` di module lain, Anda perlu mengimpornya (seperti module Nest lainnya). Sebagai alternatif, deklarasikan sebagai [module global](/modules#global-module) dengan menetapkan property `isGlobal` pada objek opsi menjadi `true`, seperti yang ditunjukkan di bawah ini. Dalam kasus tersebut, setelah `CacheModule` dimuat di root module (misalnya, `AppModule`), Anda tidak perlu mengimpornya di module lain.

```typescript
CacheModule.register({
  isGlobal: true,
});
```

#### Override cache global

Saat `CacheInterceptor` diikat secara global, entri cache disimpan di bawah key yang dibuat secara otomatis dari URL request. Anda dapat meng-override pengaturan cache tertentu (`@CacheKey()` dan `@CacheTTL()`) per method untuk menyesuaikan strategi caching bagi masing-masing method controller. Hal ini paling relevan saat menggunakan [store cache yang berbeda](/data/caching#menggunakan-store-cache-alternatif).

Anda juga dapat menerapkan decorator `@CacheTTL()` ke controller untuk menetapkan TTL bagi semua route di dalamnya. Saat pengaturan TTL tingkat controller dan tingkat method keduanya didefinisikan, pengaturan tingkat method yang diprioritaskan.

```typescript
@Controller()
@CacheTTL(5000)
export class AppController {
  @CacheKey('custom_key')
  @CacheTTL(2000)
  findAll(): string[] {
    return [];
  }
}
```

> info **Petunjuk** Decorator `@CacheKey()` dan `@CacheTTL()` diimpor dari package `@nestjs/cache-manager`.

Anda dapat menggunakan decorator `@CacheKey()` dengan atau tanpa decorator `@CacheTTL()` yang sesuai, begitu juga sebaliknya, untuk meng-override key saja atau TTL saja. Pengaturan yang tidak di-override dengan decorator akan menggunakan nilai default yang didaftarkan bersama module (lihat [Time-to-live (TTL)](/data/caching#time-to-live-ttl)).

#### WebSockets dan Microservices

Anda juga dapat menerapkan `CacheInterceptor` ke subscriber WebSocket dan pola microservice (terlepas dari transport yang digunakan).

```typescript
@@filename()
@CacheKey('events')
@UseInterceptors(CacheInterceptor)
@SubscribeMessage('events')
handleEvent(client: Client, data: string[]): string[] {
  return [];
}
@@switch
@CacheKey('events')
@UseInterceptors(CacheInterceptor)
@SubscribeMessage('events')
handleEvent(client, data) {
  return [];
}
```

Dalam konteks ini, decorator `@CacheKey()` bersifat wajib: decorator ini menentukan key yang digunakan untuk menyimpan dan mengambil data yang di-cache. Tanpanya, response tidak di-cache. Selain itu, perlu diingat bahwa Anda **tidak boleh melakukan cache pada segalanya**. Jangan pernah melakukan cache pada aksi yang menjalankan operasi bisnis alih-alih hanya melakukan query data.

Anda juga dapat menentukan waktu kedaluwarsa cache (TTL) dengan decorator `@CacheTTL()`, yang meng-override TTL default:

```typescript
@@filename()
@CacheKey('events')
@CacheTTL(1000)
@UseInterceptors(CacheInterceptor)
@SubscribeMessage('events')
handleEvent(client: Client, data: string[]): string[] {
  return [];
}
@@switch
@CacheKey('events')
@CacheTTL(1000)
@UseInterceptors(CacheInterceptor)
@SubscribeMessage('events')
handleEvent(client, data) {
  return [];
}
```

> info **Petunjuk** Di aplikasi HTTP, decorator `@CacheTTL()` berfungsi dengan atau tanpa decorator `@CacheKey()` yang sesuai. Dalam konteks WebSocket dan microservice, decorator ini tidak berpengaruh tanpa `@CacheKey()`, karena tidak ada yang di-cache tanpa key.

#### Menyesuaikan pelacakan

Secara default, Nest menggunakan URL request (di aplikasi HTTP) atau cache key yang ditetapkan melalui decorator `@CacheKey()` (di aplikasi WebSocket dan microservice) untuk mengaitkan catatan cache dengan endpoint Anda. Terkadang Anda mungkin ingin melacak catatan berdasarkan faktor lain, misalnya header HTTP (seperti `Authorization` untuk mengidentifikasi endpoint `profile` dengan benar).

Untuk melakukannya, buat subclass dari `CacheInterceptor` dan override method `trackBy()`:

```typescript
@Injectable()
class HttpCacheInterceptor extends CacheInterceptor {
  trackBy(context: ExecutionContext): string | undefined {
    return 'key';
  }
}
```

#### Menggunakan store Cache alternatif

Untuk beralih ke store cache yang berbeda, instal terlebih dahulu package yang sesuai. Misalnya, untuk menggunakan Redis, instal package `@keyv/redis`. Contoh di bawah ini juga menggunakan store dalam memori dari package `cacheable`:

```bash
$ npm install @keyv/redis cacheable
```

Setelah itu terpasang, Anda dapat mendaftarkan `CacheModule` dengan beberapa store, seperti yang ditunjukkan di bawah ini:

```typescript
import { Module } from '@nestjs/common';
import { CacheModule } from '@nestjs/cache-manager';
import { AppController } from './app.controller.js';
import { createKeyv } from '@keyv/redis';
import { Keyv } from 'keyv';
import { KeyvCacheableMemory } from 'cacheable';

@Module({
  imports: [
    CacheModule.registerAsync({
      useFactory: async () => {
        const redisStore = createKeyv('redis://localhost:6379');
        redisStore.on('error', (err) => console.error('Redis error:', err));

        return {
          stores: [
            new Keyv({
              store: new KeyvCacheableMemory({ ttl: 60000, lruSize: 5000 }),
            }),
            redisStore,
          ],
        };
      },
    }),
  ],
  controllers: [AppController],
})
export class AppModule {}
```

Contoh ini mendaftarkan dua store: `CacheableMemory` dan store Redis. `CacheableMemory` adalah store dalam memori yang dibuat dengan adapter penyimpanan `KeyvCacheableMemory`, sementara store Redis dibuat dengan helper `createKeyv()` dari `@keyv/redis`. Array `stores` menentukan store yang ingin Anda gunakan. Store pertama dalam array adalah store default, dan sisanya adalah store fallback.

> warning **Peringatan** Selalu pasang listener `'error'` pada store Redis, seperti yang ditunjukkan di atas. Saat koneksi Redis terputus, store memancarkan event `'error'`, dan Keyv akan melempar error jika tidak ada yang mendengarkannya, yang dapat membuat aplikasi Anda crash.

Lihat [dokumentasi Keyv](https://keyv.org/docs/) untuk informasi lebih lanjut tentang store yang tersedia.

#### Konfigurasi async

Anda mungkin ingin meneruskan opsi module secara asynchronous alih-alih secara statis pada waktu kompilasi. Dalam kasus ini, gunakan method `registerAsync()`, yang menyediakan beberapa cara untuk menangani konfigurasi async.

Salah satu pendekatannya adalah menggunakan fungsi factory:

```typescript
CacheModule.registerAsync({
  useFactory: () => ({
    ttl: 5000,
  }),
});
```

Factory berperilaku seperti semua factory module asynchronous lainnya: dapat bersifat `async` dan dapat meng-inject dependensi melalui `inject`.

```typescript
CacheModule.registerAsync({
  imports: [ConfigModule],
  useFactory: async (configService: ConfigService) => ({
    ttl: configService.get('CACHE_TTL'),
  }),
  inject: [ConfigService],
});
```

Sebagai alternatif, Anda dapat menggunakan sintaks `useClass`:

```typescript
CacheModule.registerAsync({
  useClass: CacheConfigService,
});
```

Konstruksi ini menginstansiasi `CacheConfigService` di dalam `CacheModule` dan menggunakannya untuk mendapatkan objek opsi. `CacheConfigService` harus mengimplementasikan interface `CacheOptionsFactory` untuk menyediakan opsi konfigurasi:

```typescript
@Injectable()
class CacheConfigService implements CacheOptionsFactory {
  createCacheOptions(): CacheModuleOptions {
    return {
      ttl: 5000,
    };
  }
}
```

Untuk menggunakan provider konfigurasi yang sudah ada yang diimpor dari module lain, gunakan sintaks `useExisting`:

```typescript
CacheModule.registerAsync({
  imports: [ConfigModule],
  useExisting: ConfigService,
});
```

Ini bekerja sama seperti `useClass`, dengan satu perbedaan penting: `CacheModule` mencari di module yang diimpor untuk menggunakan kembali `ConfigService` yang sudah dibuat alih-alih menginstansiasi miliknya sendiri.

> info **Petunjuk** `CacheModule#register`, `CacheModule#registerAsync`, dan `CacheOptionsFactory` menerima generic opsional (argumen tipe) yang mempersempit opsi konfigurasi khusus store, sehingga menjadikannya type-safe.

Anda juga dapat meneruskan `extraProviders` ke method `registerAsync()`. Provider ini digabungkan dengan provider milik module:

```typescript
CacheModule.registerAsync({
  imports: [ConfigModule],
  useClass: ConfigService,
  extraProviders: [MyAdditionalProvider],
});
```

Ini berguna saat Anda ingin menyediakan dependensi tambahan ke fungsi factory atau konstruktor class.

#### Contoh

Contoh yang berfungsi tersedia di [contoh cache](https://github.com/nestjs/nest/tree/master/sample/20-cache).
