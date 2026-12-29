### Cloudflare Workers

Cloudflare Workers dan Nest menyelesaikan masalah yang berbeda, dan banyak sistem menggunakan keduanya. Workers menjalankan fungsi-fungsi kecil di seluruh jaringan Cloudflare, dekat dengan setiap pengguna, tanpa server yang harus terus berjalan. Nest mengorganisasi backend, biasanya sebagai proses Node.js yang berjalan lama. Halaman ini membantu Anda memilih.

#### Kapan menggunakan yang mana

| Apa yang Anda bangun | Pilihan lebih tepat | Mengapa |
| --- | --- | --- |
| Logika di depan situs atau API: redirect, A/B test, penulisan ulang header, pemeriksaan token | Workers | Berjalan dekat dengan setiap pengguna, sebelum request mencapai origin Anda |
| API kecil dengan beberapa route, dan trafik yang melonjak sesekali atau hampir tidak ada | Workers | Tidak memerlukan biaya saat idle, dan tidak ada server yang harus dijalankan |
| Backend dengan banyak module, atau beberapa pengembang yang mengerjakannya | Nest | Module, dependency injection, guard, dan pipe memberikan satu struktur yang seragam, serta service mudah diuji |
| Database relasional dengan transaksi dan connection pool | Nest | Proses yang berjalan lama mempertahankan pool-nya. Worker mengakses database melalui Hyperdrive atau D1 |
| Pekerjaan latar belakang yang berjalan selama beberapa menit, atau consumer queue | Nest | [Queue](/application/queues) dan [pekerjaan terjadwal](/application/task-scheduling) berjalan di dalam proses Anda. Workers memiliki Queues, Cron Triggers, dan Workflows, yang merupakan fitur bawaan Cloudflare |
| Beban kerja CPU atau memori berat, atau module Node.js native | Nest | Isolate Worker memiliki batas, sebagaimana tercantum di bawah |
| WebSocket dengan banyak room | Keduanya | Nest memiliki [gateway](/websockets/gateways), dan Workers memiliki Durable Objects |
| Sesuatu yang harus berjalan di cloud lain, atau di server Anda sendiri | Nest | Berjalan di mana pun Node.js berjalan, sedangkan binding Worker seperti KV dan D1 mengikat kode ke Cloudflare |

Cloudflare [mencantumkan batasannya](https://developers.cloudflare.com/workers/platform/limits/), yang dapat berubah. Saat penulisan ini, sebuah isolate mendapatkan memori 128 MB dan waktu satu detik untuk memulai, serta satu request mendapatkan waktu CPU 30 detik secara default, hingga 5 menit pada paket berbayar.

#### Gunakan keduanya

Sebuah Worker dapat ditempatkan di depan aplikasi Nest: Worker menjawab apa yang bisa dijawab di edge, dan meneruskan sisanya. Cookie, header, dan body diteruskan tanpa perubahan:

```typescript
@@filename(worker)
interface Env {
  API_ORIGIN: string;
}

export default {
  fetch(request: Request, env: Env) {
    const { pathname, search } = new URL(request.url);
    if (pathname.startsWith('/api/')) {
      return fetch(`${env.API_ORIGIN}${pathname}${search}`, request);
    }
    return new Response(`Hello from ${request.cf?.colo ?? 'the edge'}`);
  },
};
```

Nest kemudian berjalan di host Node.js mana pun (lihat [Deployment](/deployment)), termasuk [Cloudflare Containers](https://developers.cloudflare.com/containers/), yang menjalankan image container berdampingan dengan Workers Anda.

#### Bisakah Nest berjalan di Worker?

Bisa, tetapi Nest tidak mendukungnya secara resmi, dan ini jarang menjadi yang terbaik dari keduanya. Workers mengimplementasikan `node:http`, sehingga adapter Express dapat berjalan di `workerd`. Sebuah aplikasi dengan satu controller dan satu provider berukuran sekitar 500 KB setelah di-gzip. Hal yang perlu diantisipasi:

- **Dependency injection membutuhkan `@Inject()`.** Workers melakukan bundle dengan esbuild, yang tidak memancarkan metadata decorator, sehingga sebuah dependency perlu disebutkan token-nya, seperti pada `constructor(@Inject(TodosService) todos: TodosService)`.
- **Package opsional harus di-alias.** Nest memuat package seperti `class-validator` dan `@nestjs/microservices` hanya jika terpasang, tetapi bundler tetap mencoba me-resolve-nya.
- **Aplikasi melakukan bootstrap di setiap isolate baru**, dan waktu tersebut dihitung terhadap batas startup. State di memori tidak dibagikan antar-isolate.
- **Beberapa fitur tidak tersedia**, seperti [gateway WebSocket](/websockets/gateways), [shutdown hook](/fundamentals/lifecycle-events), dan [transport microservice](/microservices/basics) TCP.

Jika Anda menginginkan Workers untuk sebagian besar backend, framework yang ditulis khusus untuk Workers adalah pilihan yang lebih tepat. Jika Anda menginginkan Nest, jalankan di lingkungan yang menyediakan proses jangka panjang, dan tempatkan Worker di depannya.
