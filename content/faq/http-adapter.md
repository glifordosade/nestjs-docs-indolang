### Adapter HTTP

Terkadang, Anda mungkin perlu mengakses server HTTP yang mendasarinya, baik dari dalam konteks aplikasi Nest maupun dari luar konteks tersebut.

Setiap server HTTP atau instance library native (spesifik platform) (misalnya, Express atau Fastify) dibungkus dalam sebuah **adapter**. Adapter tersebut didaftarkan sebagai provider yang tersedia secara global, sehingga Anda dapat mengambilnya dari konteks aplikasi atau menginjeksinya ke provider lain.

#### Strategi di luar konteks aplikasi

Untuk mendapatkan referensi ke `HttpAdapter` dari luar konteks aplikasi, panggil method `getHttpAdapter()`:

```typescript
@@filename()
const app = await NestFactory.create(AppModule);
const httpAdapter = app.getHttpAdapter();
```

#### Sebagai injectable

Untuk mendapatkan referensi ke `HttpAdapterHost` dari dalam konteks aplikasi, injeksikan seperti provider lainnya (misalnya, menggunakan injeksi constructor):

```typescript
@@filename()
export class CatsService {
  constructor(private adapterHost: HttpAdapterHost) {}
}
@@switch
@Dependencies(HttpAdapterHost)
export class CatsService {
  constructor(adapterHost) {
    this.adapterHost = adapterHost;
  }
}
```

> info **Petunjuk** `HttpAdapterHost` diimpor dari package `@nestjs/core`.

`HttpAdapterHost` **bukan** `HttpAdapter` yang sebenarnya. Untuk mendapatkan instance `HttpAdapter` yang sebenarnya, baca property `httpAdapter`-nya:

```typescript
const adapterHost = app.get(HttpAdapterHost);
const httpAdapter = adapterHost.httpAdapter;
```

`httpAdapter` adalah instance adapter HTTP yang membungkus framework yang mendasarinya. Objek ini merupakan instance dari `ExpressAdapter`, `FastifyAdapter`, atau `NodeAdapter` (semuanya memperluas `AbstractHttpAdapter`).

Objek adapter mengekspos beberapa method untuk berinteraksi dengan server HTTP. Untuk mengakses instance library (misalnya, instance Express, atau request listener `NodeRouter` pada adapter Node) secara langsung, panggil method `getInstance()`:

```typescript
const instance = httpAdapter.getInstance();
```

#### Event listening

Untuk menjalankan kode saat server mulai mendengarkan request yang masuk, subscribe ke stream `listen$`:

```typescript
this.httpAdapterHost.listen$.subscribe(() =>
  console.log('HTTP server is listening'),
);
```

`HttpAdapterHost` juga mengekspos property boolean `listening` yang menunjukkan apakah server saat ini sedang mendengarkan:

```typescript
if (this.httpAdapterHost.listening) {
  console.log('HTTP server is listening');
}
```
