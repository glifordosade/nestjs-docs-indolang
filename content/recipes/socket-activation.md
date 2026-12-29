### Aktivasi socket

Dengan aktivasi socket, manajer layanan membuka socket pendengar untuk aplikasi Anda. [systemd](https://systemd.io/) mendengarkan pada port tersebut, memulai aplikasi saat koneksi pertama tiba, dan menyerahkan socket kepadanya. Koneksi yang tiba saat aplikasi mulai atau restart menunggu dalam antrean kernel alih-alih ditolak.

Ini berguna untuk layanan yang jarang dipanggil, seperti alat internal, panel admin, atau berbagai layanan pada mesin pengembangan atau staging. Jika aplikasi juga keluar setelah beberapa waktu tanpa request, layanan seperti itu tidak menggunakan memori saat tidak ada yang menggunakannya. Konsekuensinya adalah cold start: request pertama setelah jeda harus menunggu hingga Node.js memuat aplikasi dan Nest melakukan bootstrap.

> info **Petunjuk** Mendengarkan pada socket yang diteruskan oleh manajer layanan adalah fitur dari [`server.listen()`](https://nodejs.org/api/net.html#serverlistenhandle-backlog-callback) di Node.js. Fitur ini tidak didukung di Windows.

#### Unit systemd

Buat sebuah unit socket, misalnya `/etc/systemd/system/my-app.socket`:

```bash
[Socket]
ListenStream=3000

[Install]
WantedBy=sockets.target
```

Di sebelahnya, buat sebuah unit layanan dengan nama yang sama, `/etc/systemd/system/my-app.service`:

```bash
[Service]
WorkingDirectory=/srv/my-app
ExecStart=/usr/bin/node dist/main.js
Restart=on-failure
```

Kemudian aktifkan socket-nya saja. systemd akan menjalankan `my-app.service` pada koneksi pertama:

```bash
$ sudo systemctl daemon-reload
$ sudo systemctl enable --now my-app.socket
```

> warning **Peringatan** Jalankan `node` secara langsung di `ExecStart`. systemd meneruskan socket sebagai file descriptor `3` dan mengatur variabel lingkungan `LISTEN_FDS` dan `LISTEN_PID`, di mana `LISTEN_PID` adalah ID proses yang dijalankannya. Dengan `npm start`, `nest start`, atau skrip shell di antaranya, `LISTEN_PID` tidak cocok dengan proses aplikasi Anda. Proses bootstrap di bawah ini kemudian akan beralih kembali mendengarkan pada port, yang akan gagal dengan `EADDRINUSE` karena systemd sudah memegangnya.

> info **Petunjuk** Untuk mencobanya tanpa berkas unit, jalankan `systemd-socket-activate --listen=3000 node dist/main.js`. Perintah ini meneruskan socket dengan cara yang sama, tetapi hanya menjalankan aplikasi satu kali. Perintah ini juga tidak meneruskan variabel seperti `NODE_ENV` kecuali Anda menyebutkannya dengan `--setenv=NODE_ENV`.

#### Bootstrap

Di berkas `main.ts` Anda, dengarkan pada socket yang diteruskan saat aplikasi dijalankan dengan cara ini, dan pada port jika tidak:

```typescript
@@filename(main)
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks();

  // Set by systemd when it passes the listening socket to this process
  const activated =
    process.env.LISTEN_FDS === '1' &&
    process.env.LISTEN_PID === String(process.pid);

  if (activated) {
    await app.listen({ fd: 3 } as any);
  } else {
    await app.listen(process.env.PORT ?? 3000);
  }
}

await bootstrap();
```

Adapter Express dan Node meneruskan objek opsi ke `server.listen()` Node.js apa adanya, tetapi tipe `listen()` mereka hanya menerima port, sehingga diperlukan cast. Adapter Fastify menerima `fd` dalam opsi listen bertipe miliknya:

```typescript
const app = await NestFactory.create<NestFastifyApplication>(
  AppModule,
  new FastifyAdapter(),
);
// ...
await app.listen({ fd: 3 });
```

#### Keluar saat idle

systemd tidak menghentikan aplikasi dengan sendirinya. Untuk membebaskan memorinya, biarkan aplikasi keluar setelah beberapa waktu tanpa request, dan systemd akan memulainya kembali pada koneksi berikutnya. Helper berikut menghitung request yang sedang berjalan pada server HTTP yang mendasarinya, sehingga berfungsi dengan setiap adapter dan juga melihat request yang tidak pernah mencapai route handler:

```typescript
@@filename(exit-when-idle)
import type { INestApplication } from '@nestjs/common';
import type { Server } from 'node:http';

export function exitWhenIdle(app: INestApplication, idleMs: number) {
  const server: Server = app.getHttpServer();
  let inFlight = 0;
  let timer: NodeJS.Timeout | undefined;

  const scheduleExit = () => {
    timer = setTimeout(async () => {
      await app.close();
      process.exit(0);
    }, idleMs);
  };

  server.on('request', (req, res) => {
    inFlight++;
    clearTimeout(timer);
    res.once('close', () => {
      if (--inFlight === 0) {
        scheduleExit();
      }
    });
  });
  scheduleExit();
}
```

Panggil fungsi tersebut setelah aplikasi mendengarkan pada socket yang diteruskan:

```typescript
if (activated) {
  await app.listen({ fd: 3 } as any);
  exitWhenIdle(app, 5 * 60_000); // Exit after 5 minutes without requests
}
```

`app.close()` menjalankan [shutdown hook](/fundamentals/lifecycle-events#penutupan-aplikasi) yang sama seperti yang dilakukan `enableShutdownHooks()` saat systemd menghentikan layanan dengan `SIGTERM`. Kode keluar `0` memberi tahu systemd bahwa layanan berhenti dengan bersih, sehingga `Restart=on-failure` tidak menjalankannya kembali. systemd tetap membuka salinan socket miliknya sendiri, sehingga koneksi yang tiba saat aplikasi keluar akan menunggu proses mulai berikutnya.

Helper ini hanya menghitung request HTTP. Stream server-sent events dihitung hingga klien terputus, tetapi koneksi WebSocket yang terbuka tidak dihitung. Jika aplikasi Anda menggunakan WebSocket, hitung juga socket dari event `upgrade` server hingga socket tersebut ditutup.

#### Hal yang perlu diingat

- Gunakan `Restart=on-failure`, bukan `Restart=always`. Dengan `always`, systemd akan segera menjalankan aplikasi kembali setelah berhenti saat idle.
- Health check dan pemantau uptime yang mengirim request ke aplikasi akan menyalakannya dan membuatnya tetap berjalan.
- Tugas terjadwal (lihat [Penjadwalan tugas](/application/task-scheduling)) dan konsumen antrean tidak berjalan saat aplikasi dihentikan. Jalankan di dalam proses yang tetap menyala.
- Request pertama setelah jeda menunggu seluruh bootstrap selesai, termasuk koneksi database yang dibuka oleh [async provider](/fundamentals/async-providers). Bab [Serverless](/faq/serverless) menunjukkan cara mempersingkatnya. Node.js juga dapat menggunakan kembali [compile cache](https://nodejs.org/api/module.html#module-compile-cache) miliknya di antara waktu mulai: tambahkan `Environment=NODE_COMPILE_CACHE=/var/cache/my-app` dan `CacheDirectory=my-app` ke service unit. Node.js menulis cache saat proses keluar, dan proses yang dihentikan oleh `SIGTERM` tanpa `enableShutdownHooks()` tidak akan menulisnya.
