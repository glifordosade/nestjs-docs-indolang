### Server-Sent Events

Server-Sent Events (SSE) adalah teknologi server push yang memungkinkan klien menerima pembaruan otomatis dari server melalui koneksi HTTP. Setiap notifikasi dikirim sebagai blok teks yang diakhiri dengan sepasang baris baru (lihat [Server-sent events di MDN](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events) untuk mempelajari lebih lanjut).

> info **Petunjuk** Untuk contoh Server-Sent Events dalam aplikasi lengkap, yang melakukan streaming pembaruan khusus proyek milik masing-masing pengguna, ikuti [Membangun API manajemen proyek di Node.js](/tutorials/project-management-api).

#### Penggunaan

Untuk mengaktifkan Server-Sent Events pada sebuah route (route yang didaftarkan di dalam **class controller**), beri anotasi pada handler route dengan decorator `@Sse()`.

```typescript
@Sse('sse')
sse(): Observable<MessageEvent> {
  return interval(1000).pipe(map((_) => ({ data: { hello: 'world' } })));
}
```

> info **Petunjuk** Decorator `@Sse()` dan interface `MessageEvent` diimpor dari package `@nestjs/common`, sedangkan `Observable`, `interval`, dan `map` diimpor dari package `rxjs`.

> warning **Peringatan** Route Server-Sent Events harus mengembalikan stream `Observable` (atau `Promise` yang me-resolve ke salah satunya, seperti yang ditunjukkan [di bawah](/http/server-sent-events#pemutusan-koneksi-klien)). Untuk melakukan streaming dari async generator, `ReadableStream`, atau web `Response` sebagai gantinya, kembalikan dari route biasa: lihat [Streaming responses](/http/streaming-responses).

Pada contoh di atas, kita mendefinisikan sebuah route bernama `sse` yang menyebarkan pembaruan real-time. Klien dapat mendengarkan event ini menggunakan [EventSource API](https://developer.mozilla.org/en-US/docs/Web/API/EventSource).

Method `sse()` mengembalikan sebuah `Observable` yang memancarkan beberapa objek `MessageEvent` (dalam contoh ini, objek `MessageEvent` baru setiap detik). Setiap objek `MessageEvent` harus mematuhi interface berikut agar sesuai dengan spesifikasi:

```typescript
export interface MessageEvent {
  data?: string | object;
  id?: string;
  type?: string;
  retry?: number;
  comment?: string;
}
```

Objek `data` diserialisasi ke JSON. Property `type` dikirim sebagai field `event` SSE, dan `comment` dikirim sebagai baris komentar, yang diabaikan oleh klien `EventSource` (berguna, misalnya, sebagai keep-alive). Jika Anda tidak mengatur `id`, Nest akan memberikan ID yang terus bertambah untuk setiap event.

Dengan ini, Anda dapat membuat instance dari class `EventSource` di aplikasi sisi klien Anda, dengan meneruskan route `/sse` (yang cocok dengan path yang diteruskan ke decorator `@Sse()` di atas) sebagai argumen constructor.

Instance `EventSource` membuka koneksi persisten ke server HTTP, yang mengirimkan event dalam format `text/event-stream`. Koneksi tetap terbuka hingga ditutup dengan memanggil `EventSource.close()`.

Setelah koneksi terbuka, pesan yang masuk dari server disampaikan ke kode Anda dalam bentuk event. Jika pesan yang masuk memiliki field `event`, event yang dipicu memiliki nama yang sama dengan nilai field tersebut. Jika tidak ada field `event`, sebuah event `message` generik akan dipicu (lihat [dokumentasi EventSource di MDN](https://developer.mozilla.org/en-US/docs/Web/API/EventSource)).

```javascript
const eventSource = new EventSource('/sse');
eventSource.onmessage = ({ data }) => {
  console.log('New message', JSON.parse(data));
};
```

#### Kode status dan header

Sebuah route `@Sse()` mengirimkan header yang diatur dengan decorator `@Header()`. Mulai dari NestJS v12.1.3, route ini juga mengirimkan kode status yang diatur oleh handler atau interceptor-nya pada response sebelum stream dimulai, dan, pada Fastify, header yang diatur oleh keduanya (Express sudah mengirimkannya sebelumnya). Untuk mengaturnya di dalam handler, inject response dengan decorator `@Res()` dan opsi `passthrough` diaktifkan:

```typescript
@Sse('sse')
sse(@Res({ passthrough: true }) res: Response): Observable<MessageEvent> {
  res.status(202);
  res.header('x-version', '1.0.0');
  return interval(1000).pipe(map((_) => ({ data: { hello: 'world' } })));
}
```

> info **Petunjuk** `Res` diimpor dari package `@nestjs/common`, dan tipe `Response` dari package `express`. Pada Fastify, gunakan tipe `FastifyReply` dari package `fastify`.

#### Pemutusan koneksi klien

Saat klien menutup koneksi SSE (misalnya, dengan `eventSource.close()`), Nest secara otomatis berhenti berlangganan (unsubscribe) dari `Observable` yang dikembalikan. Hal ini menghentikan aliran event dan membersihkan semua resource terkait, termasuk timer interval pada contoh di atas.

Untuk menjalankan logika teardown kustom saat klien terputus, gunakan operator `finalize`:

```typescript
@Sse('sse')
sse(): Observable<MessageEvent> {
  return interval(1000).pipe(
    map((_) => ({ data: { hello: 'world' } })),
    finalize(() => console.log('Client disconnected')),
  );
}
```

> info **Petunjuk** Operator `finalize` (diimpor dari `rxjs`) mengeksekusi callback-nya setiap kali `Observable` berakhir: karena selesai, terjadi error, atau berhenti berlangganan (termasuk pemutusan koneksi klien). Hal ini menjadikannya tempat yang tepat untuk melepas resource eksternal, seperti cursor database atau file handle, yang terikat pada stream.

Handler `@Sse()` dapat bersifat async dengan mengembalikan `Promise<Observable>` alih-alih `Observable` secara langsung. Hal ini umum dilakukan saat stream memerlukan penyiapan yang berat sebelum event pertama dapat dihasilkan, seperti membuka cursor database, memperoleh sesi model, atau melakukan otorisasi terhadap layanan downstream.

```typescript
@Sse('stream')
async stream(): Promise<Observable<MessageEvent>> {
  const session = await createSession();

  return new Observable(subscriber => {
    // ...produce events from `session`
  });
}
```

Hal ini menyisakan celah. Jika klien terputus **saat promise masih dalam proses resolve**, Nest tidak pernah berlangganan ke `Observable` yang dikembalikan, karena Nest tidak memulai producer yang konsumennya sudah tidak ada. Itu adalah perilaku yang tepat untuk stream, tetapi berarti logika teardown milik `Observable` tidak pernah dijalankan, dan apa pun yang dialokasikan selama penyiapan (`session` di atas) akan bocor.

Untuk menutup celah tersebut, suntikkan `AbortSignal` milik request menggunakan decorator `@SseSignal()`:

```typescript
import { MessageEvent, Sse, SseSignal } from '@nestjs/common';
import { EMPTY, Observable } from 'rxjs';

@Sse('stream')
async stream(@SseSignal() signal: AbortSignal): Promise<Observable<MessageEvent>> {
  const session = await createSession();

  if (signal.aborted) {
    // The client disconnected during setup. The Observable below will never be
    // subscribed, so release the resource here.
    await session.close();
    return EMPTY;
  }

  return new Observable(subscriber => {
    const stream = session.start();
    stream.on('data', data => subscriber.next({ data }));

    return () => {
      stream.stop();
      session.close();
    };
  });
}
```

#### Masa hidup signal

Signal mewakili masa hidup dari **response SSE**, bukan hanya koneksinya. Signal akan dibatalkan (aborted) setelah stream berakhir karena alasan apa pun:

- klien terputus;
- `Observable` selesai;
- `Observable` mengalami error.

Hal ini menjadikan signal sebagai satu hook pembersihan untuk keseluruhan request. Alih-alih menduplikasi teardown di listener `abort` dan fungsi teardown milik `Observable` itu sendiri, Anda dapat menghubungkan resource ke signal satu kali dan melepaskannya di setiap jalur keluar:

```typescript
@Sse('stream')
async stream(@SseSignal() signal: AbortSignal): Promise<Observable<MessageEvent>> {
  // The signal aborts when the response ends, so the fetch is canceled whether
  // the client disconnected or the stream simply finished.
  const upstream = await fetch(UPSTREAM_URL, { signal });

  return new Observable(subscriber => {
    // ...
  });
}
```

Karena signal juga dibatalkan saat penyelesaian normal, `signal.aborted` hanya bermakna sebagai pemeriksaan "apakah klien sudah pergi?" **selama penyiapan**, sebelum `Observable` dikembalikan. Pada titik tersebut, stream belum mungkin selesai, sehingga signal yang dibatalkan secara tidak ambigu berarti klien telah terputus.

> warning **Perhatian** Pembersihan yang dihubungkan ke event `abort` dapat berjalan bersamaan dengan fungsi teardown milik `Observable`, jadi pastikan pembersihan tersebut bersifat idempoten.

Di dalam producer, Anda juga dapat menggunakan signal untuk mengakhiri stream saat klien pergi:

```typescript
return new Observable<MessageEvent>(subscriber => {
  const timer = setInterval(() => subscriber.next({ data: 'tick' }), 1000);
  const onAbort = () => subscriber.complete();

  signal.addEventListener('abort', onAbort, { once: true });

  return () => {
    clearInterval(timer);
    signal.removeEventListener('abort', onAbort);
  };
});
```

> info **Petunjuk** `@SseSignal()` hanya diisi pada route `@Sse()`; pada route handler lainnya, nilainya menjadi `undefined`. Decorator ini bekerja dengan cara yang sama pada platform Express dan Fastify.

#### Klien yang lambat

Sebuah `Observable` tidak dapat dijeda, sehingga event menunggu di memori untuk klien yang tidak membacanya. Begitu lebih dari 4 juta karakter data event menunggu klien yang stream-nya tertahan, Nest mencatat peringatan dan memutus koneksi seolah-olah klien telah terputus, yang juga berhenti berlangganan dari `Observable`. Sebuah `EventSource` kemudian terhubung kembali sambil mengirimkan ID dari event terakhir yang diterimanya. Sebuah event dihitung dari panjang `data`, `comment`, `type`, dan `id`-nya, dan minimal 16 karakter, apa pun isinya.

Untuk route yang mengalirkan data dalam jumlah besar lebih cepat daripada kecepatan baca kliennya, naikkan batasnya dengan opsi `maxPendingDataLength`, atau atur ke `0` atau `Infinity` untuk menghapus batas tersebut:

```typescript
@Sse('logs', { maxPendingDataLength: 64 * 1024 * 1024 })
logs(): Observable<MessageEvent> {
  // ...
}
```

Nilai yang bukan angka, seperti `NaN` yang dihasilkan `Number()` dari variabel lingkungan yang belum diatur, akan menggunakan nilai default.

#### Contoh

Contoh yang berfungsi tersedia di [sampel 28-sse](https://github.com/nestjs/nest/tree/master/sample/28-sse).
