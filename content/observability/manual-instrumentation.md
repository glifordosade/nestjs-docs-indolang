### Instrumentasi manual

Sebagian besar SDK adalah instrumentasi otomatis: Anda mengonfigurasinya sekali dan SDK akan menentukan apa yang harus dicatat. `TracerService` adalah bagian manualnya. Lakukan injeksi di mana saja dalam aplikasi Anda untuk menambahkan span di dalam request yang sudah ditelusuri (traced), melampirkan konteks ke request tersebut, menangkap error yang Anda tangani sendiri, dan melaporkan metrik Anda sendiri.

```typescript
@@filename(cats.service)
import { Injectable } from '@nestjs/common';
import { TracerService } from '@nestjs/observe';

@Injectable()
export class CatsService {
  constructor(private readonly tracerService: TracerService) {}
}
```

`ObserveModule.forRoot()` mendaftarkan module global yang mengekspor `TracerService`, sehingga Anda dapat melakukan injeksi di module mana pun tanpa mengimpor `ObserveModule` lagi. (`forRootAsync()` juga bersifat global, kecuali Anda meneruskan `global: false`.) Setiap method membaca trace dari konteks async di sekitarnya. Di luar request, job, atau operasi berinstrumentasi lainnya, tidak ada trace untuk dilampirkan sehingga tidak ada yang dicatat: `createSpan()` menjalankan callback-nya tanpa ditelusuri, `activeSpan()` menghasilkan span yang tidak mencatat apa pun, `setAttribute()` tidak melakukan apa pun, `getAttribute()` mengembalikan `undefined`, `captureError()` tidak mencatat apa pun dan mencatat peringatan satu kali, dan `currentTraceId()` mengembalikan `null`. Sebelum SDK 0.3.27, pemanggilan ini melempar error. [Metrik kustom](#metrik-kustom) tidak terikat pada trace dan bekerja di mana saja.

#### Membuat span

`createSpan(name, callback)` menjalankan callback di dalam span baru yang bersarang di bawah span yang sedang aktif, dan mengembalikan promise berupa nilai kembalian callback. Durasi span adalah durasi callback, jadi gunakan `await` untuk apa pun yang ingin Anda ukur:

```typescript
@@filename(cats.service)
async findOne(id: string, activeUser: ActiveUserData) {
  return this.tracerService.createSpan('cats.findOne', async (span) => {
    span.addTags({ userId: activeUser.sub, catId: id });
    return this.catsRepository.findOne(id);
  });
}
```

Span bersarang berdasarkan call stack: pemanggilan `createSpan()` di dalam callback `createSpan()` lain menjadi child-nya, yang menghasilkan tampilan waterfall pada halaman detail trace. Callback dapat bersifat sinkron atau asinkron. Span berinstrumentasi otomatis (method controller, provider, pemanggilan database) dan span kustom Anda berbagi tree yang sama, sehingga span yang diberi nama secara manual muncul tepat di tempat ia dijalankan relatif terhadap hal lainnya.

Argumen `span` adalah `TraceSpanDelegate`. Method `addTags(tags)` miliknya (atau `setTag(key, value)` untuk satu entri) melampirkan pasangan key-value hanya ke span tersebut. Seperti opsi `tags` yang dijelaskan di [SDK → Tag dan atribut kustom](/observability/sdk#tag-dan-atribut-kustom), tag tersebut dapat dicari dan ditampilkan pada span di tampilan trace. Perbedaannya ada pada cakupan: opsi tersebut mencakup setiap request, sementara tag ini hanya mencakup satu span.

`activeSpan()` menghasilkan `TraceSpanDelegate` dari span yang sedang aktif tanpa membuat span baru. Gunakan untuk memberi tag pada span yang melingkupinya dari kode yang tidak membuatnya:

```typescript
const span = await this.tracerService.activeSpan();
span.addTags({ cacheHit: 'false' });
```

Jika tidak ada span yang aktif, method ini menghasilkan span yang tidak mencatat apa pun, sehingga tag yang ditambahkan ke sana diabaikan.

<figure><img src="https://www.observe.nestjs.com/docs/sdk/spans.webp" alt="Spans" /></figure>

> info **Petunjuk** Tampilan analitik **Spans** mengagregasi berdasarkan nama span, di seluruh route yang memanggilnya. Pilih nama yang menggambarkan pekerjaannya (`orders.recalculate`, `cache.lookup`) alih-alih pemanggilnya, sehingga dashboard dapat memberi tahu Anda apakah sesuatu lambat di mana saja atau hanya dari satu endpoint.

#### Menangkap error yang ditangani

Error yang merambat keluar dari controller, job, atau span dicatat secara otomatis. `captureError()` ditujukan untuk error yang tidak merambat: apa pun yang Anda tangkap dan tangani tetapi tetap ingin terlihat di dashboard:

```typescript
try {
  await this.billing.sync(accountId);
} catch (error) {
  await this.tracerService.captureError(error as Error, {
    accountId,
    retryable: 'true',
  });
}
```

Error tersebut dilampirkan ke trace saat ini, bersama tag opsional yang dicatat bersamanya, dan mendapatkan perlakuan source-context yang sama seperti error lain yang tertangkap jika [`sourceContext`](/observability/sdk#konteks-sumber-error) diaktifkan.

#### Atribut dengan cakupan request

`setAttribute(key, value)` dan `getAttribute(key)` menulis dan membaca penyimpanan konteks milik trace itu sendiri. Nilainya aktif selama durasi request dan dapat dibaca dari mana saja di hilir, tanpa meneruskannya melalui setiap signature fungsi:

```typescript
this.tracerService.setAttribute('tenantId', tenant.id);
// ...later, in a different service on the same request
const tenantId = this.tracerService.getAttribute('tenantId');
```

`getAttribute()` mengembalikan `undefined` untuk key yang belum pernah diatur, dan di luar konteks yang ditelusuri, di mana `setAttribute()` tidak melakukan apa pun. Atribut yang diatur dalam guard, interceptor, atau pemanggilan lain yang ditelusuri akan tetap ada selama sisa request.

Trace id berada di penyimpanan yang sama, sehingga `getAttribute(traceIdKey)` mengambil trace id saat ini, misalnya untuk mengorelasikan dengan sistem eksternal atau untuk [meneruskannya ke layanan lain](/observability/distributed-tracing). `currentTraceId()` adalah pintasan untuk pencarian tersebut, dan mengembalikan `null` di luar konteks yang ditelusuri.

Untuk memberi tipe pada penyimpanan tersebut, teruskan bentuknya sebagai argumen tipe pertama `TracerService`. Key dan nilai kemudian akan diperiksa terhadap tipe tersebut, termasuk path bersarang:

```typescript
interface RequestStore {
  tenantId: string;
  flags: { betaCheckout: boolean };
}

@Injectable()
export class CheckoutService {
  constructor(private readonly tracerService: TracerService<RequestStore>) {}

  enableBeta() {
    this.tracerService.setAttribute('flags.betaCheckout', true);
  }
}
```

> info **Petunjuk** `ObserveModule` juga mengekspor instance `AsyncLocalStorage` yang menyimpan konteks trace, di bawah class `AsyncLocalStorage`. Penyimpanan setiap operasi adalah sebuah `Map` yang dapat Anda baca dan tulis secara langsung; `setAttribute()`/`getAttribute()` adalah cara yang bertipe untuk mengaksesnya. Jika Anda sudah menggunakan pola yang dijelaskan dalam resep [Async local storage](/recipes/async-local-storage), penyimpanan ini dapat menggantikan penyimpanan buatan Anda sendiri: simpan nilai Anda di dalam `Map` miliknya, dan biarkan SDK yang membuka penyimpanan tersebut, karena `run()` atau `enterWith()` dengan penyimpanan Anda sendiri akan menggantikan penyimpanan milik operasi tersebut. Jika Anda tetap menyimpan penyimpanan Anda sendiri juga, sediakan di bawah token Anda sendiri alih-alih class `AsyncLocalStorage`.

#### Metrik kustom

Tersedia tiga tipe metrik, masing-masing dibuat berdasarkan nama (atau diambil, jika nama tersebut sudah ada). Metrik ini melapor ke bagian **Custom** di dashboard, dan Anda dapat membuat alert padanya seperti metrik bawaan lainnya.

Berbeda dengan method di atas, metrik tidak terikat pada trace, sehingga Anda dapat melaporkannya dari mana saja, termasuk kode startup dan shutdown, hook `onModuleInit()`, dan cron job.

| Method    | Untuk                                                                           | Method pelaporan |
| --------- | ------------------------------------------------------------------------------- | ---------------- |
| `counter` | Nilai yang hanya bertambah - request yang dilayani, pesanan masuk, retry        | `increment()`    |
| `gauge`   | Nilai yang bisa naik dan turun - panjang antrean, koneksi aktif, rasio cache    | `increment()`, `decrement()`, `setValue(value)` |
| `summary` | Distribusi yang ingin Anda hitung kuantilnya - latensi, ukuran payload          | `observe(value)` |

```typescript
@@filename(cats.service)
this.tracerService
  .counter('cats.lookups', { description: 'Number of cat lookups' })
  .increment();

this.tracerService
  .gauge('cats.active.sessions', {
    kind: 'ratio',
    initialValue: 0,
    description: 'Number of active sessions',
  })
  .increment();

const latency = this.tracerService.summary('cats.lookup.duration', {
  description: 'Duration of cat lookups in milliseconds',
});
const startedAt = performance.now();
try {
  return await this.catsRepository.findOne(id);
} finally {
  // Observed in a finally so a failed lookup still lands in the distribution -
  // dropping the slow failures is how a latency summary ends up flattering itself.
  latency.observe(performance.now() - startedAt);
}
```

Memanggil `counter('orders.placed')` dua kali mengembalikan instance yang sama, sehingga Anda tidak perlu menyimpan referensi di sebuah field, meskipun melakukannya lebih ringan pada hot path. Meneruskan atribut pada pemanggilan berikutnya akan memperbarui deskripsi dan label metrik yang ada di tempat.

| Atribut        | Berlaku untuk           | Deskripsi                                                                                                                                      |
| -------------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `description`  | counter, gauge, summary | Ditampilkan di samping metrik pada dashboard. Sangat layak diatur: nama metrik saja jarang dapat menjelaskan dirinya sendiri bagi pembaca.     |
| `labels`       | counter, gauge, summary | Dimensi yang digunakan untuk memecah metrik, sehingga grafik dapat dipisahkan alih-alih menampilkan satu garis agregat.                        |
| `initialValue` | counter, gauge          | Nilai awal. Hanya diterapkan selama metrik masih di `0`, sehingga deklarasi saat restart tidak menimpa nilai yang sudah dihitung.              |
| `kind`         | gauge                   | `'ratio'` (default) untuk nilai yang berdiri sendiri per laporan, atau `'additive'` untuk nilai yang dijumlahkan di seluruh instance pelapor.  |
| `sampleSize`   | summary                 | Berapa banyak observasi per label yang disimpan untuk menghitung kuantil, yang membatasi memori summary saat berada di bawah beban.             |

<figure><img src="https://www.observe.nestjs.com/docs/sdk/custom-metrics.webp" alt="Custom metrics" /></figure>

Metrik yang telah dideklarasikan tetapi belum pernah dilaporkan akan terbaca sebagai "unknown" alih-alih `0` di dashboard. Ini adalah status yang sebenarnya, bukan data yang hilang: "kami belum pernah menerima kabar dari metrik ini" dan "metrik ini saat ini bernilai nol" adalah fakta yang berbeda, dan menampilkan yang kedua sebagai pengganti yang pertama akan menyembunyikan deploy yang bermasalah.

#### Ringkasan API

| Method                            | Butuh trace | Deskripsi                                                           |
| --------------------------------- | :---------: | ------------------------------------------------------------------- |
| `createSpan(name, callback)`      |      ✓      | Jalankan `callback` di dalam child span baru; mengembalikan hasilnya |
| `activeSpan()`                    |      ✓      | Menghasilkan `TraceSpanDelegate` dari span yang sedang berlangsung  |
| `captureError(error, tags?)`      |      ✓      | Mencatat error yang ditangani pada trace saat ini                   |
| `setAttribute(key, value)`        |      ✓      | Menulis ke penyimpanan konteks dengan cakupan request               |
| `getAttribute(key)`               |      ✓      | Membaca dari penyimpanan konteks dengan cakupan request             |
| `currentTraceId()`                |      ✗      | Trace id yang aktif, atau `null` di luar trace                      |
| `counter(name, attributes?)`      |      ✗      | Mengambil atau membuat metrik yang terus bertambah secara monoton   |
| `gauge(name, attributes?)`        |      ✗      | Mengambil atau membuat metrik yang dapat naik dan turun             |
| `summary(name, attributes?)`      |      ✗      | Mengambil atau membuat metrik distribusi dengan kuantil             |

#### Langkah selanjutnya

- [Distributed tracing](/observability/distributed-tracing) - gunakan `currentTraceId()` untuk menjaga satu trace lintas batas layanan.
- [Dashboard](/observability/dashboard) - tempat span, error yang tertangkap, dan metrik kustom ditampilkan.
