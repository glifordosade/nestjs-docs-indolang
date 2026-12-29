### Streaming response

Sebuah route handler dapat mengembalikan `Response` standar web, `ReadableStream`, atau async iterable seperti async generator. Nest mengirimkannya saat dihasilkan, dengan backpressure, dan menghentikannya ketika klien terputus. Ini bekerja sama pada adapter Express, Fastify, dan Node.

Gunakan ini untuk jawaban yang membutuhkan waktu lama untuk dihasilkan atau terlalu besar untuk disimpan di memori: token dari LLM, request yang diproxy ke API lain, atau ekspor berukuran besar.

> info **Petunjuk** Ini memerlukan `@nestjs/core` 12.4.0 atau yang lebih baru. Pada versi yang lebih lama, sebagian besar nilai ini dijawab dengan objek JSON kosong dan status 200.

#### Mengembalikan sebuah stream

Cara paling singkat untuk melakukan streaming adalah async generator. Setiap nilai yang dihasilkan (yield) akan dikirim segera setelah klien dapat menerimanya:

```typescript
@Get('story')
async *story() {
  for await (const token of this.llm.stream('Tell me a story')) {
    yield token;
  }
}
```

Jika Anda sudah memiliki `Response`, kembalikan saja. `toTextStreamResponse()` dari AI SDK mengembalikan salah satunya, dan `fetch()` juga menghasilkan (resolve ke) salah satunya, begitu pula promise atau `Observable` dari nilai tersebut. Untuk menghentikan pemanggilan model saat klien pergi, lihat [Pemutusan koneksi klien](/http/streaming-responses#pemutusan-koneksi-klien):

```typescript
@Post('chat')
chat(@Body() { messages }: ChatDto) {
  return streamText({ model, messages }).toTextStreamResponse();
}

@Get('quotes')
quotes() {
  return fetch('https://quotes.example.com/latest');
}
```

`ReadableStream` memberi Anda kontrol paling besar, karena ia langsung mengetahui kapan klien telah pergi (lihat [Pemutusan koneksi klien](/http/streaming-responses#pemutusan-koneksi-klien)):

```typescript
@Get('ticker')
ticker() {
  let timer: NodeJS.Timeout;
  return new ReadableStream({
    start(controller) {
      timer = setInterval(() => controller.enqueue(`${Date.now()}\n`), 1000);
    },
    cancel() {
      clearInterval(timer);
    },
  });
}
```

> info **Petunjuk** `Response` dan `ReadableStream` adalah global di Node.js, sehingga tidak ada yang perlu diimpor.

Objek lain yang memiliki method `Symbol.asyncIterator` juga dihitung, termasuk `Readable` dari Node.js. Array, `Set`, dan sync iterable lainnya tetap diserialisasi sebagai JSON. Sebuah thenable yang juga memiliki method tersebut, seperti query Mongoose, akan di-await seperti biasa.

#### Apa yang dapat dihasilkan oleh stream

Setiap chunk dikirim sesuai dengan tipenya:

| Chunk                                       | Dikirim sebagai                              | `Content-Type` default      |
| ------------------------------------------- | -------------------------------------------- | --------------------------- |
| String                                      | Teks UTF-8                                   | `text/plain; charset=utf-8` |
| `Uint8Array`, `Buffer`, data biner lainnya  | Byte apa adanya                              | `application/octet-stream`  |
| Apa pun lainnya                             | Satu baris JSON ([NDJSON](https://github.com/ndjson/ndjson-spec)) | `application/x-ndjson`      |

Chunk pertama menentukan `Content-Type` default. Tetapkan milik Anda sendiri dengan `@Header()`, yang akan diprioritaskan:

```typescript
@Get('events')
@Header('Content-Type', 'text/event-stream')
async *events() {
  yield 'data: hello\n\n';
}
```

Chunk `undefined` tidak mengirim apa pun, dan chunk yang ditolak oleh `JSON.stringify()`, seperti `BigInt`, akan menggagalkan stream.

#### Status dan header

Dengan generator atau `ReadableStream`, `@HttpCode()` dan `@Header()` berlaku seperti pada route lainnya. Itu termasuk status default dari `POST`, yaitu 201: tambahkan `@HttpCode(200)` jika klien Anda mengharapkan 200.

Sebuah `Response` adalah jawaban lengkap, sehingga status dan headernya lebih diprioritaskan daripada yang ditetapkan sebelumnya, baik oleh `@HttpCode()`, `@Header()`, guard, maupun middleware. Header yang tidak ditetapkannya tetap dipertahankan, seperti header CORS, dan nilai `Set-Cookie`-nya ditambahkan ke nilai yang sudah ada. `Response` tanpa `Content-Type` dikirim sebagai `application/octet-stream`, kecuali `@Header()` atau middleware telah menetapkan yang lain. `Response` selalu memiliki status, 200 kecuali Anda menetapkannya, sehingga `@HttpCode()` tidak berpengaruh padanya.

```typescript
@Post('jobs')
createJob() {
  // A 202, not the 201 of POST. CORS headers set earlier are kept.
  return new Response(this.jobs.progress(), {
    status: 202,
    headers: { 'Content-Type': 'application/x-ndjson' },
  });
}
```

`Response` dengan body `null`, seperti 204 atau yang dihasilkan oleh `Response.redirect()`, dikirim dengan status dan headernya tanpa body.

`fetch()` mendekode body dari response yang dikembalikannya, tetapi membiarkan header `Content-Encoding` dan `Content-Length` tetap ada, bersama header yang mendeskripsikan koneksinya, seperti `Keep-Alive`. Nest menghapus header ini dari `Response` yang berasal dari `fetch()`, sehingga Anda dapat mengembalikannya apa adanya. `Response` yang Anda bangun darinya, seperti dengan `new Response(upstream.body, upstream)`, dikirim dengan header yang Anda berikan, jadi hapus sendiri header tersebut.

#### Error

Header menunggu chunk pertama, karena tidak ada exception filter yang dapat menjawab setelah header dikirim. Jadi, error sebelum chunk pertama sama seperti error lainnya di dalam route handler: error tersebut melewati [exception filter](/exception-filters), dan klien menerima response error yang semestinya.

```typescript
@Get('story')
async *story() {
  // Answered with a 404
  const story = await this.findStory();
  if (!story) {
    throw new NotFoundException();
  }
  yield* story.chapters;
}
```

Untuk mengirim header sebelum chunk pertama siap, misalnya agar klien mengetahui bahwa koneksi sudah terbuka, lakukan yield string kosong terlebih dahulu. Mulai saat itu, error tidak dapat lagi mencapai exception filter.

Setelah header dikirim, error akan dicatat ke log, dan koneksi ditutup secara tiba-tiba alih-alih diakhiri secara normal, sehingga jawaban yang terpotong tidak disalahartikan sebagai jawaban lengkap: `fetch()` akan reject saat membaca body, dan `curl` akan melaporkan error. Jika klien Anda perlu mengetahui apa yang salah, jadikan informasi tersebut sebagai bagian dari apa yang Anda stream, dan tangkap error tersebut sendiri di dalam generator.

Body yang sudah dibaca (misalnya dengan `await response.text()`) atau yang terkunci tidak dapat dikirim, sehingga gagal dengan status 500 alih-alih tidak mengirim apa pun. Async generator tidak dapat mengetahuinya: generator yang sudah berjalan hingga akhir cukup tidak mengirim apa pun.

#### Pemutusan koneksi klien

Saat klien terputus, termasuk sebelum chunk pertama, Nest menghentikan stream sehingga pemanggilan LLM berbayar tidak terus berjalan tanpa ada yang menerima:

- `ReadableStream`, atau body dari `Response`, dibatalkan, yang langsung memanggil `cancel()`-nya;
- Node.js `Readable` dihancurkan (destroyed);
- `return()` dari async generator dipanggil, yang menjalankan blok `finally`-nya.

```typescript
@Get('story')
async *story() {
  const llm = await this.llm.connect();
  try {
    for await (const token of llm.stream('Tell me a story')) {
      yield token;
    }
  } finally {
    await llm.close();
  }
}
```

> warning **Peringatan** JavaScript mengantrekan `return()` hingga `yield` berikutnya pada async generator, sehingga generator yang sedang menunggu di dalam `await` baru berhenti setelah `await` tersebut selesai. Jika upstream dapat diam dalam waktu lama, gunakan `ReadableStream`, yang `cancel()`-nya berjalan secara langsung.

Menghentikan stream tidak selalu menghentikan apa yang memasok datanya. Membatalkan `Response` dari `toTextStreamResponse()` milik AI SDK, misalnya, tetap membiarkan pemanggilan model berjalan hingga selesai—dan tetap menagih biaya—kecuali `abortSignal`-nya dibatalkan. Untuk menghentikan pemanggilan saat klien pergi, batalkan dari `cancel()`:

```typescript
@Post('chat')
chat(@Body() { messages }: ChatDto) {
  const abort = new AbortController();
  const answer = streamText({ model, messages, abortSignal: abort.signal });
  const reader = answer.textStream.getReader();
  return new ReadableStream({
    async pull(controller) {
      const { done, value } = await reader.read();
      if (done) {
        controller.close();
      } else {
        controller.enqueue(value);
      }
    },
    cancel() {
      abort.abort();
    },
  });
}
```

Periksa hal ini untuk setiap `Response` yang diberikan oleh library kepada Anda.

#### Klien yang lambat

Chunk berikutnya hanya dibaca ketika klien mampu menerimanya, sehingga klien yang membaca dengan lambat akan memperlambat producer alih-alih memenuhi memori server. Async generator cukup tetap terjeda di `yield`-nya, dan `pull()` pada `ReadableStream` tidak dipanggil.

Sesuatu di antara Nest dan klien masih dapat menahan chunk. Middleware [compression](/http/compression) dan proxy seperti nginx melakukan buffer terhadap response: untuk nginx, atur header `X-Accel-Buffering: no`.

#### Request HEAD

Request `HEAD` tidak mengirim stream: generator bahkan tidak dimulai, dan `ReadableStream` dibatalkan. Mulai NestJS v12.7, web stream dimulai terlebih dahulu sebelum dibatalkan, sehingga stream Node.js di dalamnya ditutup. Oleh karena itu, generator yang dibungkus dalam `Response` akan berjalan hingga chunk pertamanya. Kembalikan generator itu sendiri jika memulainya memerlukan biaya atau sumber daya besar. Status dan header dikirim seperti biasa, tetapi karena chunk pertama tidak pernah dibaca, route yang mengandalkan `Content-Type` default akan menjawab `application/octet-stream`. Atur dengan `@Header()` jika hal tersebut penting.

#### Interceptor

Sebuah [interceptor](/interceptors) melihat stream sebagai satu nilai tunggal, yang sampai kepadanya sebelum streaming dimulai. Jadi `finalize()` dan `timeout()`-nya selesai sebelum stream berakhir, dan interceptor tidak melihat chunk-chunk tersebut.

Stream tidak dapat dikirim sebagai bagian dari sesuatu yang lain. Jika sebuah interceptor memasukkannya ke dalam objek biasa, seperti yang dilakukan interceptor global yang menempatkan setiap hasil di bawah kunci `data`, Nest mengirim stream yang ditemukannya di sana, sementara route lain tetap mempertahankan wrapper-nya. Nest hanya memeriksa satu tingkat kedalaman: stream yang bersarang lebih dalam, atau disimpan oleh instance sebuah class, diserialisasi seperti nilai lainnya. Interceptor juga dapat:

- meneruskannya, seperti dengan `tap()`;
- menggantinya dengan stream lain, misalnya stream yang membaca stream pertama dan mengubah setiap chunk;
- mengembalikan nilai lain apa pun, seperti pemberitahuan atau `null`, yang akan dikirim Nest sebagai gantinya.

Stream yang diubah oleh interceptor menjadi nilai biasa, misalnya melalui round trip JSON, dikirim sebagai nilai tersebut: objek JSON kosong untuk async generator atau `ReadableStream`. Stream milik handler yang tidak dikirim akan dihentikan setelah response berakhir, sehingga interceptor tidak dapat terus membacanya setelah itu.

`ClassSerializerInterceptor` dan `StandardSchemaSerializerInterceptor` mengganti stream dengan stream yang [menserialisasi](/application/serialization) setiap objek yang di-yield, saat objek tersebut di-yield, sehingga `@Exclude()`, grup `@Expose()`, `@Transform()`, dan schema berlaku pada setiap baris JSON. String dan chunk biner dikirim apa adanya, begitu pula `Response` dan Node.js `Readable` yang tidak berada dalam object mode, dan `StandardSchemaSerializerInterceptor` membiarkan stream apa adanya pada route tanpa schema.

Interceptor yang terikat di luar keduanya menerima async iterable sebagai pengganti `ReadableStream` atau `Readable` dalam object mode. Kepergian klien dan request `HEAD` menghentikan stream handler sebagaimana tanpa interceptor ini. Objek yang gagal diserialisasi, karena `@Transform()` melempar error atau objek tidak sesuai dengan schema, membuat stream gagal seperti [error](/http/streaming-responses#error) lainnya: dengan 500 sebelum chunk pertama, dan dengan menutup koneksi setelahnya.

#### Handler yang menggunakan @Res()

Handler yang menyuntikkan response dengan `@Res()` mengirimkannya sendiri, sehingga Nest mengabaikan apa yang dikembalikannya, dan generator tidak pernah dimulai. Dengan opsi `passthrough` dari `@Res()`, stream yang dikembalikan dikirim seperti biasa.

#### Memilih cara streaming

- **Sebuah stream**, seperti dijelaskan di sini, untuk apa pun yang dihasilkan seiring waktu, dalam format apa pun, yang dibaca dengan `fetch()`.
- [**`@Sse()`**](/http/server-sent-events) untuk event yang dikirim ke `EventSource` dari sebuah `Observable`, dengan ID event dan kemampuan penyambungan ulang (reconnection) yang dimungkinkannya.
- [**`StreamableFile`**](/http/file-upload#streaming-file) untuk berkas, dengan `Content-Disposition` dan `Content-Length`-nya.
