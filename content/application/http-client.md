### HTTP client

Sebagian besar aplikasi memanggil layanan lain melalui HTTP. Package `@nestjs/http-client` menyediakan client untuk keperluan ini, yang dibangun di atas `fetch` API bawaan Node.js. Package ini menambahkan hal-hal yang tidak disediakan `fetch`: base URL, header default, body JSON, parameter path dan query, response bertipe, timeout, retry, interceptor, dan client bernama. Anda mengonfigurasinya sebagai module Nest dan meng-inject-nya seperti provider lainnya.

Package ini tidak memiliki dependensi selain `@nestjs/common` dan `@nestjs/core`. Setiap method mengembalikan Promise, sehingga Anda melakukan `await` pada request dan menangani kegagalan dengan `try`/`catch`. Jika Anda lebih suka Observable, lihat [Working with RxJS](/application/http-client#working-with-rxjs).

> info **Petunjuk** Package ini menggantikan `HttpModule` berbasis Axios dari `@nestjs/axios`, yang sebelumnya dijelaskan pada bab ini. `@nestjs/axios` tetap tersedia. Lihat [Migrating from @nestjs/axios](/application/http-client#migrating-from-nestjsaxios) untuk beralih.

#### Instalasi

Untuk memulai, instal package berikut:

```bash
$ npm i --save @nestjs/http-client
```

#### Memulai

Impor `HttpClientModule` ke dalam module yang melakukan request, dan daftarkan sebuah client dengan method `register()`:

```typescript
@@filename(cats.module)
import { Module } from '@nestjs/common';
import { HttpClientModule } from '@nestjs/http-client';
import { CatsService } from './cats.service.js';

@Module({
  imports: [
    HttpClientModule.register({
      baseUrl: 'https://api.example.com/v1',
      timeout: '5s',
    }),
  ],
  providers: [CatsService],
})
export class CatsModule {}
```

Lalu inject class `HttpClient`:

```typescript
@@filename(cats.service)
import { Injectable } from '@nestjs/common';
import { HttpClient } from '@nestjs/http-client';
import type { Cat } from './interfaces/cat.interface.js';

@Injectable()
export class CatsService {
  constructor(private readonly http: HttpClient) {}

  async findAll(): Promise<Cat[]> {
    const { data } = await this.http.get<Cat[]>('/cats');
    return data;
  }
}
```

Request dikirim ke `https://api.example.com/v1/cats`. URL relatif ditambahkan ke `baseUrl` dengan tepat satu `/` di antara keduanya, sehingga prefix `/v1` tetap dipertahankan (berbeda dengan `new URL('/cats', base)`, yang akan menghilangkannya). Client tanpa `baseUrl` memerlukan URL absolut.

Seperti method `register()` lainnya, setiap pemanggilan membuat client untuk module yang mengimpornya. Agar client dapat di-inject di setiap module, atur `isGlobal: true`.

#### Client bernama

Sebuah aplikasi biasanya berkomunikasi dengan beberapa layanan upstream, masing-masing dengan base URL, kredensial, dan timeout sendiri. Berikan `name` pada setiap client:

```typescript
@@filename(repos.module)
@Module({
  imports: [
    HttpClientModule.register({
      name: 'github',
      baseUrl: 'https://api.github.com',
      headers: { accept: 'application/vnd.github+json' },
    }),
  ],
  providers: [ReposService],
})
export class ReposModule {}
```

dan inject dengan decorator `@InjectHttpClient()`:

```typescript
@@filename(repos.service)
@Injectable()
export class ReposService {
  constructor(@InjectHttpClient('github') private readonly github: HttpClient) {}
}
```

Client yang didaftarkan tanpa nama adalah client default, yang di-inject sebagai `HttpClient`. Fungsi `getHttpClientToken(name)` mengembalikan token injeksi sebuah client, yang berguna dalam pengujian dan provider kustom.

#### Default tingkat aplikasi

Pengaturan yang dipakai bersama oleh semua client, seperti header `user-agent`, timeout, kebijakan retry, atau interceptor logging, ditempatkan di `HttpClientModule.forRoot()`. Impor sekali saja, di root module. Module ini selalu bersifat global:

```typescript
@@filename(app.module)
@Module({
  imports: [
    HttpClientModule.forRoot({
      headers: { 'user-agent': 'cats-service/1.0' },
      timeout: '10s',
    }),
    CatsModule,
    ReposModule,
  ],
})
export class AppModule {}
```

`forRoot()` tidak mendaftarkan client itu sendiri, dan tidak menerima `baseUrl`. Pengaturan milik setiap client menang atas defaultnya, dengan tiga pengecualian: header digabungkan (atur header ke `null` pada client untuk menghapus default), pengaturan retry digabungkan field demi field, dan interceptor dari `forRoot()` dijalankan sebelum interceptor milik client.

#### Konfigurasi async

Untuk membangun opsi client dari provider lain, seperti `ConfigService` dari bab [configuration](/application/configuration#memulai), gunakan `registerAsync()`:

```typescript
@@filename(repos.module)
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { HttpClientModule, type Duration } from '@nestjs/http-client';
import { ReposService } from './repos.service.js';

@Module({
  imports: [
    HttpClientModule.registerAsync({
      name: 'github',
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        baseUrl: config.getOrThrow<string>('GITHUB_API_URL'),
        headers: { authorization: `Bearer ${config.getOrThrow<string>('GITHUB_TOKEN')}` },
        timeout: config.get<Duration>('GITHUB_TIMEOUT', '5s'),
      }),
    }),
  ],
  providers: [ReposService],
})
export class ReposModule {}
```

Factory dapat bersifat `async`. Factory mengembalikan opsi yang sama dengan `register()`, bertipe `HttpClientFactoryOptions`, kecuali `name`, `isGlobal`, `imports`, dan class interceptor: Nest memerlukannya untuk membangun module, sebelum factory dijalankan, sehingga diletakkan di samping `useFactory`. Factory yang mengembalikan salah satunya akan menghentikan aplikasi saat startup.

Sebagai ganti factory, Anda dapat memberikan class yang mengimplementasikan interface `HttpClientOptionsFactory`. Nest membuat instance-nya di dalam module milik client dan memanggil method `createHttpClientOptions()`:

```typescript
@@filename(github-client.config)
@Injectable()
export class GithubClientConfig implements HttpClientOptionsFactory {
  constructor(private readonly config: ConfigService) {}

  createHttpClientOptions(): HttpClientFactoryOptions {
    return { baseUrl: this.config.getOrThrow<string>('GITHUB_API_URL') };
  }
}
```

```typescript
HttpClientModule.registerAsync({
  name: 'github',
  imports: [ConfigModule],
  useClass: GithubClientConfig,
});
```

Untuk memakai ulang provider yang sudah ada alih-alih membuat salinan privat, berikan `useExisting: GithubClientConfig`, dengan module yang mengekspornya di `imports`. `forRootAsync()` bekerja dengan cara yang sama. Class `useClass` atau `useExisting`-nya mengimplementasikan `HttpClientModuleOptionsFactory`, dengan method `createHttpClientModuleOptions()`.

#### Membuat request

Sebuah client memiliki method untuk setiap verb HTTP: `get()`, `post()`, `put()`, `patch()`, `delete()`, `head()`, dan `options()`. Masing-masing menerima URL dan objek opsi opsional, lalu di-resolve menjadi `HttpResponse`. Method `request()` menerima verb sebagai opsi `method`.

```typescript
@@filename(repos.service)
@Injectable()
export class ReposService {
  constructor(@InjectHttpClient('github') private readonly github: HttpClient) {}

  async findAll(org: string): Promise<Repo[]> {
    const { data } = await this.github.get<Repo[]>('/orgs/:org/repos', {
      params: { org },
      query: { type: 'public', sort: 'updated', topic: ['nest', 'typescript'] },
    });
    return data;
  }

  async createIssue(owner: string, repo: string, issue: CreateIssueDto): Promise<Issue> {
    const { data } = await this.github.post<Issue>('/repos/:owner/:repo/issues', {
      params: { owner, repo },
      json: issue,
    });
    return data;
  }
}
```

Opsi-opsinya mencerminkan apa yang dibaca controller Nest dari sebuah request:

- `params` mengisi segmen `:name` pada path, dengan URI-encoding. Segmen tanpa nilai akan melempar error, bahkan ketika `params` dihilangkan, begitu pula key yang tidak cocok dengan segmen mana pun, atau nilai yang akan memindahkan request ke endpoint lain (string kosong, `.`, atau `..`).
- `query` adalah objek atau instance `URLSearchParams`, yang ditambahkan ke query yang sudah ada di URL. Array mengulang key (`topic=nest&topic=typescript`), nilai `Date` menjadi string ISO, dan nilai `null` serta `undefined` dilewati. Request pertama di atas dikirim ke `https://api.github.com/orgs/nestjs/repos?type=public&sort=updated&topic=nest&topic=typescript`.
- `json` diserialisasi dengan `JSON.stringify()`, dan mengatur header `content-type: application/json` kecuali Anda sudah mengaturnya.
- `body` diteruskan ke `fetch` apa adanya: string, `Buffer`, `FormData`, `URLSearchParams`, `Blob`, stream web atau Node.js, atau async iterable. Berikan `json` atau `body`, jangan keduanya. Request `GET` atau `HEAD` dengan body akan melempar error sebelum apa pun dikirim.
- `headers` digabungkan di atas header milik client. Nilai `null` menghapus sebuah header.
- `timeout`, `retry`, `signal`, `throwOnHttpError`, `redirect`, dan `dispatcher` menimpa pengaturan client untuk satu request, dan dibahas di bawah.
- `context` adalah objek bebas yang dapat dibaca oleh [interceptors](/application/http-client#interceptors).

Argumen tipe, seperti `Repo[]`, menggambarkan `data`. Tidak ada yang memeriksanya saat runtime, jadi validasi response dari API yang tidak Anda kendalikan. Opsi `responseType` mengatur cara body dibaca:

| `responseType` | `data` |
| --- | --- |
| `'auto'` (default) | JSON yang di-parse ketika `content-type` adalah JSON (termasuk tipe `+json`), jika tidak berupa string. `undefined` ketika body kosong, untuk response `204` dan `205`, dan untuk request `HEAD`. Response `304` melempar error secara default, seperti non-2xx lainnya; dengan `throwOnHttpError: false`, `data`-nya adalah `undefined`. |
| `'json'` | JSON yang di-parse, apa pun content type-nya. |
| `'text'` | Sebuah string. |
| `'arrayBuffer'` | Sebuah `ArrayBuffer`. |
| `'stream'` | Sebuah `Readable` Node.js. Lihat [Streaming responses](/application/http-client#streaming-responses). |
| `'response'` | `Response` web, dengan body yang belum dibaca. |

Tipe `data` mengikuti `responseType`, sehingga `responseType: 'text'` menghasilkan `HttpResponse<string>`. Response sukses yang body-nya bukan JSON valid, padahal diharapkan JSON, akan ditolak dengan `HttpParseError`. Objek response memiliki bentuk berikut:

```typescript
interface HttpResponse<T> {
  status: number;
  statusText: string;
  ok: boolean;
  headers: Headers; // a web Headers object: headers.get('etag')
  data: T;
  url: string; // the final URL, after redirects
  request: HttpRequest; // the request that was sent, after interceptors ran
}
```

#### Timeout dan pembatalan

`fetch` tidak memiliki timeout sendiri, selain batas 5 menit dari undici, HTTP client di dalam Node.js. Atur `timeout` pada setiap client, dalam milidetik atau sebagai string durasi seperti `'500ms'`, `'5s'`, atau `'2m'`. Nilai yang tidak valid gagal saat startup, dengan error yang menyebut nama opsinya. `0` berarti tanpa timeout, yang merupakan default.

Timeout berlaku untuk **setiap percobaan**, bukan untuk keseluruhan pemanggilan. Timeout mencakup interceptor pada percobaan tersebut dan pembacaan body response. Untuk `responseType: 'stream'` dan `'response'`, timeout berhenti begitu header diterima, sehingga unduhan yang panjang tidak terputus. Ketika timeout habis, percobaan gagal dengan `HttpTimeoutError`, dan request dicoba ulang seperti setelah [transient failure](/application/http-client#percobaan-ulang) lainnya.

Untuk membatalkan request, berikan `AbortSignal` sebagai opsi `signal`. Signal ini digabungkan dengan timeout. Request yang dibatalkan ditolak dengan `reason` dari signal, seperti pada `fetch`, dan tidak pernah dicoba ulang, bahkan saat menunggu di antara dua percobaan.

Karena adanya retry, sebuah pemanggilan dapat memakan waktu hingga `attempts × timeout`, ditambah jeda antar percobaan. Untuk membatasi keseluruhan pemanggilan, berikan deadline sebagai signal:

```typescript
const { data } = await this.github.get<Repo>('/repos/:owner/:repo', {
  params: { owner, repo },
  signal: AbortSignal.timeout(10_000),
});
```

Deadline ditolak dengan `DOMException` bernama `TimeoutError`, yang dipetakan oleh `toHttpException()` menjadi `504 Gateway Timeout`, seperti `HttpTimeoutError`. Untuk menggabungkannya dengan signal lain, gunakan `AbortSignal.any([signal, AbortSignal.timeout(10_000)])`.

#### Percobaan Ulang

Percobaan ulang (retry) **aktif secara default**. Tanpa konfigurasi apa pun, client melakukan hingga 3 percobaan untuk `GET`, `HEAD`, `OPTIONS`, `PUT`, dan `DELETE`, yaitu method yang didefinisikan HTTP sebagai idempoten. Client akan mencoba ulang setelah:

- kesalahan koneksi, seperti koneksi yang ditolak atau di-reset (termasuk reset saat body sedang dibaca),
- timeout per percobaan,
- response `408`, `429`, `500`, `502`, `503`, dan `504`.

Di antara percobaan, client menunggu dengan exponential backoff dan full jitter: jeda acak hingga 200 ms setelah percobaan pertama, hingga 400 ms setelah percobaan kedua, dan seterusnya, dengan batas maksimum 30 detik. Header response `Retry-After`, dalam detik atau sebagai tanggal HTTP, menggantikan backoff tersebut. Jika nilai yang diminta melebihi batas maksimum, client tidak menunggu sama sekali dan langsung mengembalikan (atau melempar) response `429` atau `503`. Request yang body-nya berupa stream tidak pernah dicoba ulang karena percobaan pertama sudah mengonsumsinya.

Opsi `retry` menerima jumlah percobaan, `false` untuk satu percobaan saja, atau sebuah objek:

```typescript
HttpClientModule.register({
  name: 'github',
  baseUrl: 'https://api.github.com',
  retry: {
    attempts: 4, // in total, including the first request
    backoff: { delay: '500ms', factor: 2, maxDelay: '5s', jitter: 'full' },
    retryIf: (error, attempt) => !(error instanceof HttpNetworkError),
    methods: ['GET', 'HEAD', 'OPTIONS', 'PUT', 'DELETE'],
    statusCodes: [408, 429, 500, 502, 503, 504],
  },
}),
```

Setiap field yang tidak Anda sertakan akan tetap menggunakan nilai default-nya. `backoff` juga dapat berupa fungsi yang menerima nomor percobaan yang gagal dan error-nya, lalu mengembalikan sebuah durasi. `jitter` dapat bernilai `'full'`, `'equal'` (setidaknya setengah dari jeda yang dihitung), atau `'none'`. `retryIf` hanya dipanggil untuk kegagalan yang memang akan dicoba ulang oleh client, sehingga dapat mempersempit nilai default namun tidak memperluasnya; gunakan `methods` dan `statusCodes` untuk tujuan itu. Fungsi ini menerima `HttpResponseError` (beserta `body`-nya), `HttpTimeoutError`, atau `HttpNetworkError` dari percobaan yang gagal.

Pengaturan retry bersifat berlapis: `forRoot()`, lalu client, kemudian request. Setiap lapisan hanya menimpa field yang ditetapkannya, dan lapisan berikutnya dapat mengaktifkan kembali retry setelah nilai `false` pada lapisan sebelumnya. Namun, `methods` dan `statusCodes` **menggantikan** daftar default alih-alih menambahkannya.

`POST` dan `PATCH` tidak dicoba ulang, karena mengulanginya dapat, misalnya, menagih pelanggan dua kali. Ketika API upstream mendukung idempotency key, kirimkan satu key dan aktifkan retry secara eksplisit untuk request tersebut:

```typescript
const { data } = await this.payments.post<Charge>('/charges', {
  json: charge,
  headers: { 'idempotency-key': `charge-${order.id}` },
  retry: { methods: ['POST'] },
});
```

Key tersebut mengidentifikasi operasi, sehingga setiap percobaan mengirimkan key yang sama, dan upstream mengembalikan hasil asli alih-alih membuat tagihan kedua. Menetapkan `methods: ['POST']` pada client justru akan menghentikan retry untuk `GET`, karena daftar tersebut menggantikan daftar default.

> warning **Peringatan** Retry berlipat ganda di sepanjang rantai layanan. Jika layanan A memanggil B, B memanggil C, dan setiap lompatan melakukan 3 percobaan, satu request yang gagal ke C berubah menjadi 9 panggilan ke C, yang datang tepat ketika C sedang kewalahan. Lakukan retry di satu lapisan saja, biasanya layanan yang memanggil dependensi eksternal, dan tetapkan `retry: false` pada client yang memanggil layanan Anda sendiri.

#### Menangani error

Sebuah request akan ditolak dengan salah satu error berikut, yang semuanya mewarisi class `HttpClientError`:

| Error | Kapan | Field |
| --- | --- | --- |
| `HttpResponseError` | Upstream menjawab dengan status non-2xx. | `status`, `statusText`, `headers`, `body` (JSON yang telah di-parse, atau teks biasa jika tidak), `method`, `url` |
| `HttpTimeoutError` | `timeout` habis pada percobaan terakhir. | `timeoutMs`, `method`, `url` |
| `HttpNetworkError` | Koneksi gagal: DNS, koneksi ditolak atau di-reset, TLS, atau redirect yang ditolak client (ke origin lain, atau dengan `redirect: 'error'`). | `cause` (misalnya, dengan `cause.code` bernilai `ECONNREFUSED`), `method`, `url` |
| `HttpParseError` | Response yang berhasil bukan JSON yang valid, meskipun diharapkan demikian. | `status`, `statusText`, `headers`, `body` (teks mentah), `method`, `url` |

Request yang dibatalkan akan ditolak dengan alasan dari signal, dan error yang dilempar oleh interceptor diteruskan tanpa perubahan. Request yang ditolak client untuk dikirim, seperti request dengan nilai `params` yang tidak valid, akan ditolak dengan `TypeError`. Untuk menerima response non-2xx sebagai nilai, tetapkan `throwOnHttpError: false` pada client atau pada request, lalu periksa `ok` atau `status` sendiri.

Jika salah satu error ini keluar dari route handler, Nest menjawab `500 Internal Server Error`. Namun, bagi pemanggil API Anda, upstream yang gagal biasanya berupa `502 Bad Gateway`, dan upstream yang tidak menjawab tepat waktu adalah `504 Gateway Timeout`. Fungsi `toHttpException()` memetakan error tersebut secara sesuai:

| Error | Menjadi |
| --- | --- |
| `HttpResponseError` | `502 Bad Gateway`, atau status dan body upstream ketika status tercantum di dalam `forward` |
| `HttpTimeoutError`, atau `TimeoutError` dari batas waktu `AbortSignal.timeout()` | `504 Gateway Timeout` |
| `HttpNetworkError`, `HttpParseError` | `502 Bad Gateway` |
| Lainnya, termasuk `HttpException` | Dikembalikan tanpa perubahan, sehingga Nest menanganinya seperti biasa |

```typescript
@@filename(repos.service)
async findOne(owner: string, repo: string): Promise<Repo> {
  try {
    const { data } = await this.github.get<Repo>('/repos/:owner/:repo', {
      params: { owner, repo },
    });
    return data;
  } catch (error) {
    if (error instanceof HttpResponseError && error.status === 404) {
      throw new NotFoundException(`Repository ${owner}/${repo} not found`);
    }
    throw toHttpException(error);
  }
}
```

Secara default, body upstream tidak diteruskan ke pemanggil karena dapat menjelaskan detail internal upstream. Untuk meneruskan status tertentu beserta body-nya, seperti `422` yang body-nya memberi tahu pemanggil apa yang perlu diperbaiki, gunakan `toHttpException(error, options)` dengan `forward` disetel ke `[422]`, atau ke `true` untuk semua status. Error asli disimpan sebagai `cause` dari exception.

Exception filter bawaan Nest [tidak mencatat log](/exception-filters#logging-exception) untuk `HttpException`, sehingga `502` atau `504` tidak akan meninggalkan jejak. Oleh karena itu, `toHttpException()` mencatat log setiap kegagalan yang diubahnya menjadi `5xx`, dengan konteks `HttpClient`:

```text
ERROR [HttpClient] GET https://api.github.com/repos/nestjs/nest failed with 503 Service Unavailable; answering 502 Bad Gateway
```

Tetapkan opsi `log` ke `false` ketika ada mekanisme lain, seperti exception filter Anda sendiri, yang sudah mencatat log kegagalan upstream.

Alih-alih memetakan error di setiap service, Anda dapat membiarkannya keluar dari handler tanpa perubahan dan memetakannya di dalam [exception filter](/exception-filters#mengikat-filter). Ini menjaga tempat pemanggilan tetap bebas dari `try`/`catch`, dan interceptor di luar tetap melihat error aslinya:

```typescript
@@filename(http-client-error.filter)
import { ArgumentsHost, Catch } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { HttpClientError, toHttpException } from '@nestjs/http-client';

@Catch(HttpClientError)
export class HttpClientErrorFilter extends BaseExceptionFilter {
  catch(error: HttpClientError, host: ArgumentsHost) {
    super.catch(toHttpException(error), host);
  }
}
```

Batas waktu `AbortSignal.timeout()` bukan merupakan `HttpClientError`, jadi tambahkan `DOMException` ke `@Catch()` jika Anda menggunakan batas waktu. `toHttpException()` mengembalikan `HttpException`, jadi di dalam microservice atau WebSocket handler, konversikan error tersebut menjadi `RpcException` atau `WsException` sendiri.

> info **Petunjuk** Pesan dan objek error berakhir di log, sehingga client menjaga rahasia agar tidak ikut masuk. Pesan tidak pernah menyertakan body response, dan URL di dalamnya memiliki nilai query yang disamarkan, seperti pada `GET https://api.example.com/users?email=***`. Field `url`, `headers`, dan `body` bersifat non-enumerable: kode Anda dapat membacanya, tetapi logger dan `JSON.stringify()` tidak menyertakannya.

#### Interceptors

Sebuah interceptor membungkus setiap request yang dikirim client. Interceptor menerima request dan fungsi `next` yang mengirimkannya, lalu mengembalikan web `Response` yang dihasilkan. Bentuk paling sederhana adalah sebuah fungsi:

```typescript
@@filename(api-key.interceptor)
import type { HttpClientInterceptorFn } from '@nestjs/http-client';

export function apiKeyInterceptor(apiKey: string): HttpClientInterceptorFn {
  return (request, next) => {
    request.headers.set('x-api-key', apiKey);
    return next(request);
  };
}
```

Objek `HttpRequest` menyimpan `method`, `url` (instance `URL`), `headers` (instance `Headers`), `body`, `signal`, nomor `attempt`, dan `context` dari request. Anda dapat mengubahnya langsung, atau meneruskan salinan yang sudah dimodifikasi ke `next()`. Interceptor melihat response **sebelum** pemeriksaan status, sehingga response `4xx` atau `5xx` juga sampai kepadanya. Interceptor harus mengembalikan hasil resolve dari `next()`, atau `Response` miliknya sendiri.

Ketika sebuah interceptor membutuhkan provider lain, tulis sebagai class yang mengimplementasikan interface `HttpClientInterceptor`:

```typescript
@@filename(github-auth.interceptor)
import { Injectable } from '@nestjs/common';
import type { HttpClientInterceptor, HttpHandler, HttpRequest } from '@nestjs/http-client';
import { GithubTokenService } from './github-token.service.js';

@Injectable()
export class GithubAuthInterceptor implements HttpClientInterceptor {
  constructor(private readonly tokens: GithubTokenService) {}

  async intercept(request: HttpRequest, next: HttpHandler): Promise<Response> {
    request.headers.set('authorization', `Bearer ${await this.tokens.getToken()}`);
    return next(request);
  }
}
```

Teruskan interceptor pada array `interceptors` di `register()` atau `forRoot()`, atau di samping `useFactory` pada varian async:

```typescript
@@filename(repos.module)
@Module({
  imports: [
    HttpClientModule.register({
      name: 'github',
      baseUrl: 'https://api.github.com',
      interceptors: [GithubAuthInterceptor],
    }),
  ],
  providers: [GithubTokenService, GithubAuthInterceptor, ReposService],
})
export class ReposModule {}
```

Nest me-resolve class interceptor saat aplikasi diinisialisasi, sehingga sebuah interceptor bahkan dapat bergantung pada service yang menginjeksi client yang sama. Jika class tersebut menjadi provider di mana pun dalam aplikasi, seperti `GithubAuthInterceptor` di atas, instance itulah yang dipakai. Jika tidak, Nest membuatnya di dalam module milik client itu sendiri, yang dapat melihat provider global dan module yang Anda teruskan pada opsi `imports` dari `register()`. Factory async juga dapat mengembalikan interceptor dalam opsinya, tetapi hanya fungsi dan instance, seperti `apiKeyInterceptor(config.getOrThrow('API_KEY'))`.

Interceptor berjalan sesuai urutan daftarnya, yang pertama berada paling luar, dan interceptor dari `forRoot()` berjalan sebelum milik client itu sendiri. Interceptor berjalan **sekali per percobaan**, sehingga retry mendapat token baru, dan `request.attempt` memberi tahu percobaan ke berapa yang sedang berjalan. Ketika sebuah percobaan gagal, `next()` ditolak dengan `HttpNetworkError` atau `HttpTimeoutError`, atau dengan alasan abort. Ini menjadikan interceptor tempat yang baik untuk mencatat log lalu lintas upstream:

```typescript
@@filename(http-logging.interceptor)
import { Injectable, Logger } from '@nestjs/common';
import type { HttpClientInterceptor, HttpHandler, HttpRequest } from '@nestjs/http-client';

@Injectable()
export class HttpLoggingInterceptor implements HttpClientInterceptor {
  private readonly logger = new Logger('HttpClient');

  async intercept(request: HttpRequest, next: HttpHandler): Promise<Response> {
    const target = `${request.method} ${request.url.origin}${request.url.pathname}`;
    const start = performance.now();
    try {
      const response = await next(request);
      const ms = Math.round(performance.now() - start);
      this.logger.log(`${target} ${response.status} ${ms}ms (attempt ${request.attempt})`);
      return response;
    } catch (error) {
      this.logger.warn(`${target} failed: ${(error as Error).name} (attempt ${request.attempt})`);
      throw error;
    }
  }
}
```

Jika didaftarkan dengan `HttpClientModule.forRoot()` dan `interceptors: [HttpLoggingInterceptor]`, interceptor ini mencatat log request dari setiap client. Ia mencatat path tanpa query string, yang sering memuat data pribadi atau key.

> info **Petunjuk** Untuk tracing, Anda tidak memerlukan interceptor. [NestJS Observe](/observability/distributed-tracing#http-ke-http) merekam setiap panggilan `fetch` keluar sebagai span, dan meneruskan trace id ke service Nest lainnya.

#### Streaming responses

Untuk meneruskan response besar tanpa menampungnya di memori, atur `responseType: 'stream'`. `data` adalah `Readable` Node.js, yang dapat Anda kembalikan dari route handler dalam [`StreamableFile`](/http/file-upload#streaming-file):

```typescript
@@filename(invoices.controller)
@Get(':id/pdf')
async download(@Param('id') id: string): Promise<StreamableFile> {
  const { data, headers } = await this.billing.get('/invoices/:id/pdf', {
    params: { id },
    responseType: 'stream',
  });
  return new StreamableFile(data, {
    type: headers.get('content-type') ?? 'application/pdf',
  });
}
```

Timeout berhenti begitu header diterima, sedangkan membatalkan `signal` tetap menghentikan unduhan. Response non-2xx dibaca dan dilempar sebagai `HttpResponseError`, seperti biasa. Jangan teruskan header `content-length` dari upstream sebagai opsi `length`: `fetch` mendekompresi body gzip dan brotli, sehingga stream bisa lebih panjang daripada yang tertera di header. Untuk web `ReadableStream`, gunakan `responseType: 'response'` dan baca `data.body`.

#### Proxies, TLS, dan redirect

`fetch` pada Node.js berjalan di atas undici, yang dispatcher default-nya menyimpan pool koneksi keep-alive, sehingga kasus umum tidak memerlukan konfigurasi. Untuk mengubah ukuran pool, mengarahkan melalui proxy, atau menggunakan pengaturan TLS kustom (private CA, atau client certificate), berikan dispatcher undici sebagai opsi `dispatcher`:

```typescript
@@filename(partner.module)
import { readFileSync } from 'node:fs';
import { Agent } from 'undici';

@Module({
  imports: [
    HttpClientModule.register({
      name: 'partner',
      baseUrl: 'https://partner.example.com',
      dispatcher: new Agent({
        connections: 20,
        connect: {
          ca: readFileSync('certs/partner-ca.pem'),
          cert: readFileSync('certs/client.pem'),
          key: readFileSync('certs/client-key.pem'),
        },
      }),
    }),
  ],
})
export class PartnerModule {}
```

Untuk proxy, berikan `new ProxyAgent('http://proxy.internal:3128')`. Node.js tidak mengekspos class-class ini dari built-in module, sehingga Anda harus menginstal package `undici` sendiri (`@nestjs/http-client` tidak bergantung padanya), sebaiknya dengan versi mayor yang disertakan oleh rilis Node.js Anda. `http.Agent` milik Node.js, yang diterima Axios sebagai `httpsAgent`, tidak berfungsi dengan `fetch`, dan gagal dikompilasi. Untuk mengarahkan setiap client melalui proxy dari variabel environment `HTTP_PROXY`, `HTTPS_PROXY`, dan `NO_PROXY`, jalankan Node.js dengan `--use-env-proxy` (atau setel `NODE_USE_ENV_PROXY=1`) pada rilis yang mendukungnya.

Opsi `redirect` mengatur cara response `3xx` ditangani. Client dengan `baseUrl` hanya mengikuti redirect pada origin-nya sendiri, dan gagal dengan `HttpNetworkError` untuk redirect ke host lain, karena header-nya membawa kredensial upstream tersebut (lihat [Security](/application/http-client#security)). Client tanpa `baseUrl` membiarkan `fetch` mengikuti redirect ke mana pun, dengan menghapus header `authorization` dan `cookie` saat origin berubah, tetapi tidak header lainnya.

Setel `redirect` ke `'follow'` untuk mengikuti redirect ke mana pun juga pada client dengan `baseUrl`, untuk API yang sengaja melakukan redirect ke host lain, ke `'error'` untuk gagal pada setiap redirect, atau ke `'manual'` untuk menerima response `3xx` apa adanya. Response `3xx` bukan sebuah keberhasilan, sehingga gabungkan `'manual'` dengan `throwOnHttpError: false` untuk membaca header `location`-nya.

#### Security

Client melindungi dari beberapa kesalahan umum:

- **Client dengan `baseUrl` hanya mengirim request ke origin-nya.** URL absolut pada origin yang sama, seperti link pagination, berfungsi, tetapi URL pada host lain melempar error sebelum apa pun dikirim. Redirect ke host lain juga gagal, sebelum request diulang di sana. Header dan interceptor client membawa kredensial upstream tersebut, dan URL yang berasal dari input pengguna atau dari response upstream tidak boleh menerimanya. Gunakan client tanpa `baseUrl` untuk memanggil host sembarang, atau `redirect: 'follow'` untuk API yang sengaja melakukan redirect ke host lain.
- **Parameter path di-encode.** Letakkan nilai request di `params` dan `query` alih-alih membangun path dengan interpolasi string. Nilai tersebut di-encode sebagai URI, dan nilai `params` seperti `..` melempar error alih-alih memindahkan request ke endpoint lain.
- **Kredensial di dalam URL ditolak.** `baseUrl` atau URL request seperti `https://user:pass@example.com` melempar error. Kirim kredensial pada header `authorization` sebagai gantinya. Nilai header dengan baris baru melempar error, tanpa mengutip nilainya di dalam pesan.
- **Error aman untuk dicatat di log**, seperti dijelaskan di [Handling errors](/application/http-client#menangani-error).

#### Testing

Stub `fetch` adalah cara termudah untuk menguji kode yang memanggil API eksternal. Berikan ke `HttpClientModule.forRoot()`, dan setiap client menggunakannya, sambil tetap mempertahankan base URL, header, kebijakan retry, dan interceptor-nya. Stub hanya perlu mengembalikan `Response` standar:

```typescript
@@filename(repos.service.spec)
import { Test } from '@nestjs/testing';
import { HttpClientModule } from '@nestjs/http-client';
import { vi } from 'vitest';
import { ReposModule } from './repos.module.js';
import { ReposService } from './repos.service.js';

describe('ReposService', () => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  let repos: ReposService;

  beforeEach(async () => {
    fetch.mockReset();
    const moduleRef = await Test.createTestingModule({
      imports: [HttpClientModule.forRoot({ fetch }), ReposModule],
    }).compile();
    await moduleRef.init();
    repos = moduleRef.get(ReposService);
  });

  it('lists the public repositories of an organization', async () => {
    fetch.mockResolvedValueOnce(Response.json([{ name: 'nest' }]));

    await expect(repos.findAll('nestjs')).resolves.toEqual([{ name: 'nest' }]);
    const [url] = fetch.mock.calls[0];
    expect(String(url)).toBe(
      'https://api.github.com/orgs/nestjs/repos?type=public&sort=updated&topic=nest&topic=typescript',
    );
  });

  it('retries a 503', async () => {
    fetch
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(Response.json([]));

    await expect(repos.findAll('nestjs')).resolves.toEqual([]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
```

Berikan setiap pemanggilan `Response`-nya sendiri, seperti yang dilakukan `mockResolvedValueOnce()` di atas: body response hanya dapat dibaca sekali, sehingga `mockResolvedValue()` akan memberikan response yang sudah dibaca kepada retry. Client yang menyetel opsi `fetch`-nya sendiri tetap menggunakannya, karena pengaturan client mengalahkan default `forRoot()`. Client tanpa opsi tersebut memanggil `globalThis.fetch` pada setiap request, sehingga `vi.stubGlobal('fetch', stub)` juga berfungsi.

Untuk pengujian end-to-end pada aplikasi yang sudah memanggil `forRoot()`, override opsinya. Ini menggantikan setiap opsi `forRoot()`, kecuali interceptor yang diberikan langsung ke `forRoot()` atau di samping `useFactory`, yang tetap berjalan:

```typescript
const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
  .overrideProvider(HTTP_CLIENT_MODULE_OPTIONS)
  .useValue({ fetch })
  .compile();
```

Untuk menjauhkan HTTP dari pengujian sepenuhnya, ganti client itu sendiri dengan `overrideProvider(getHttpClientToken('github'))`. Di luar Nest, misalnya dalam sebuah script, buat client dengan `new HttpClient(options)`.

#### Working with RxJS

Untuk menyusun request dengan operator RxJS, bungkus dalam Observable. `defer()` memulai request saat Observable di-subscribe, sedangkan `from()` memulainya segera:

```typescript
import { defer } from 'rxjs';

const cats$ = defer(() => this.http.get<Cat[]>('/cats'));
```

Keduanya tidak membatalkan request saat unsubscribe. Ketika Anda memerlukannya, misalnya dengan `switchMap()`, hubungkan unsubscription ke `AbortController`:

```typescript
import { Observable } from 'rxjs';

function fromRequest<T>(send: (signal: AbortSignal) => Promise<T>): Observable<T> {
  return new Observable<T>((subscriber) => {
    const controller = new AbortController();
    send(controller.signal).then(
      (value) => {
        subscriber.next(value);
        subscriber.complete();
      },
      (error) => subscriber.error(error),
    );
    return () => controller.abort();
  });
}

const cats$ = fromRequest((signal) => this.http.get<Cat[]>('/cats', { signal }));
```

#### Migrating from `@nestjs/axios`

Package `@nestjs/axios` tetap tersedia, dan kedua package dapat diinstal berdampingan selama Anda melakukan migrasi. Tabel berikut memetakan fitur-fiturnya ke `@nestjs/http-client`:

| `@nestjs/axios` | `@nestjs/http-client` |
| --- | --- |
| `HttpModule.register()` dengan `baseURL` | `HttpClientModule.register()` dengan `baseUrl` |
| `HttpModule.registerAsync()` | `HttpClientModule.registerAsync()`, yang juga menerima `name` |
| `HttpModuleOptionsFactory` dengan `createHttpOptions()` | `HttpClientOptionsFactory` dengan `createHttpClientOptions()` |
| `extraProviders` di `registerAsync()` | Module yang mengekspor provider, diberikan di `imports` |
| Satu `HttpService` per module yang mengimpor | Client bernama, di-inject dengan `@InjectHttpClient(name)` |
| Method `HttpService`, yang mengembalikan Observable | Method `HttpClient`, yang mengembalikan Promise |
| `firstValueFrom(this.httpService.get(url))` | `await this.http.get(url)` |
| `post(url, data)` | `post(url, options)`, dengan data di `json` (atau `body`) |
| `params` pada konfigurasi request | `query`. Array mengulang key, sedangkan Axios menulis `key[]=`. Di `@nestjs/http-client`, `params` mengisi segmen path `:name`, dan melempar error untuk key yang tidak cocok dengan apa pun. |
| `response.headers['etag']` | `response.headers.get('etag')` |
| `AxiosError` dengan `error.response?.status` | `HttpResponseError` dengan `error.status` dan `error.body` |
| `error.code === 'ECONNABORTED'` | `HttpTimeoutError` |
| `validateStatus: () => true` | `throwOnHttpError: false` |
| `axiosRef` (instance Axios) | Tidak ada instance di bawahnya. Gunakan opsi client, atau berikan fungsi kustom sebagai `fetch`. |
| `axiosRef.interceptors.request.use()` dan `response.use()` | `interceptors`, dengan satu fungsi untuk request sekaligus response |
| `httpsAgent` atau `proxy` | `dispatcher`, `Agent` atau `ProxyAgent` dari undici |
| `maxRedirects: 0` | `redirect: 'manual'` |
| Tanpa retry, kecuali Anda menambahkan `axios-retry` | Retry aktif secara default untuk method idempotent. `retry: false` mengembalikan perilaku Axios. |
| `timeout` untuk seluruh request | `timeout` per percobaan, juga sebagai string seperti `'5s'` |
| `onUploadProgress`, `onDownloadProgress` | Tidak ada padanannya. Hitung byte dari stream sebagai gantinya. |
