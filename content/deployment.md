### Deployment

Ketika Anda siap melakukan deploy aplikasi NestJS Anda ke produksi, ada beberapa langkah kunci yang dapat Anda ambil untuk memastikannya berjalan seefisien mungkin. Panduan ini mencakup tips penting dan praktik terbaik untuk melakukan deploy aplikasi NestJS Anda dengan sukses.

Jika Anda lebih memilih untuk tidak mengelola infrastruktur sendiri, [Mau](https://mau.nestjs.com/ 'Deploy Nest'), platform deployment resmi kami, membawa Anda ke produksi di AWS dengan satu perintah. Langsung menuju [Deployment mudah dengan Mau](/deployment#deployment-mudah-dengan-mau), atau baca terus untuk memahami konsep dasar yang berlaku bagi pilihan hosting apa pun.

#### Prasyarat

Sebelum melakukan deploy aplikasi NestJS Anda, pastikan Anda memiliki:

- Aplikasi NestJS yang berfungsi dan siap untuk deployment.
- Akses ke platform deployment atau server tempat Anda dapat menghosting aplikasi Anda.
- Semua variabel lingkungan yang diperlukan telah diatur untuk aplikasi Anda.
- Semua layanan yang diperlukan, seperti database, telah diatur dan siap digunakan.
- Node.js 20.19 atau yang lebih baru (22.12 atau yang lebih baru pada lini 22.x) yang terpasang di platform deployment Anda, seperti dijelaskan dalam [Prasyarat](/first-steps#prasyarat). Lebih disarankan versi Node.js yang masih dalam LTS aktif.

> info **Petunjuk** Dengan [Mau](https://mau.nestjs.com/ 'Deploy Nest'), sebagian besar daftar di atas ditangani untuk Anda: platform ini menyediakan server, database dan broker yang dibutuhkan aplikasi Anda, serta variabel lingkungan, sehingga satu-satunya prasyarat yang tersisa hanyalah aplikasi itu sendiri.

#### Melakukan build aplikasi Anda

Untuk melakukan build aplikasi NestJS Anda, kompilasi kode TypeScript Anda ke dalam JavaScript. Proses ini menghasilkan direktori `dist` yang berisi file hasil kompilasi. Build aplikasi Anda dengan menjalankan perintah berikut:

```bash
$ npm run build
```

Perintah ini biasanya menjalankan `nest build` di balik layar, yang merupakan wrapper di sekitar kompilator TypeScript dengan beberapa fitur tambahan (seperti menyalin aset). Jika Anda memiliki skrip build kustom, Anda dapat menjalankannya secara langsung. Untuk monorepo Nest CLI, teruskan nama proyek yang akan di-build sebagai argumen (`npm run build my-app`).

Setelah kompilasi berhasil, Anda akan melihat direktori `dist` di root proyek Anda yang berisi file hasil kompilasi, dengan `main.js` sebagai entry point. Jika Anda memiliki file `.ts` di direktori root proyek Anda (dan `tsconfig.json` Anda dikonfigurasi untuk mengompilasinya), file tersebut juga dikompilasi ke dalam direktori `dist`, yang mengubah struktur direktori: alih-alih `dist/main.js`, Anda akan mendapatkan `dist/src/main.js`. Ingatlah hal tersebut saat mengonfigurasi server Anda.

#### Lingkungan produksi

Lingkungan produksi Anda adalah tempat aplikasi Anda dapat diakses oleh pengguna eksternal. Ini bisa berupa platform berbasis cloud seperti [AWS](https://aws.amazon.com/) (dengan EC2, ECS, dll.), [Azure](https://azure.microsoft.com/), atau [Google Cloud](https://cloud.google.com/), atau server khusus yang Anda kelola, seperti [Hetzner](https://www.hetzner.com/).

Untuk menyederhanakan proses deployment dan menghindari pengaturan manual, Anda dapat menggunakan [Mau](https://mau.nestjs.com/ 'Deploy Nest'), platform resmi kami untuk melakukan deploy aplikasi NestJS di AWS. Platform ini memberi Anda keunggulan AWS yang tercantum di bawah tanpa mengharuskan Anda mengonfigurasi apa pun sendiri. Lihat [Deployment mudah dengan Mau](/deployment#deployment-mudah-dengan-mau) untuk detailnya.

Beberapa keunggulan menggunakan **platform berbasis cloud** atau layanan seperti [Mau](https://mau.nestjs.com/ 'Deploy Nest') meliputi:

- Skalabilitas: Menskalakan aplikasi Anda seiring bertambahnya basis pengguna Anda.
- Keamanan: Memanfaatkan fitur keamanan bawaan dan sertifikasi kepatuhan.
- Pemantauan: Memantau performa dan kesehatan aplikasi Anda secara real time.
- Keandalan: Memastikan aplikasi Anda selalu tersedia dengan jaminan uptime yang tinggi.

Di sisi lain, platform berbasis cloud biasanya lebih mahal daripada self-hosting, dan Anda mungkin memiliki lebih sedikit kendali atas infrastruktur di baliknya. VPS sederhana dapat menjadi pilihan yang baik jika Anda mencari solusi yang lebih hemat biaya dan memiliki keahlian teknis untuk mengelola server sendiri. Perlu diingat bahwa Anda harus menangani tugas-tugas seperti pemeliharaan server, keamanan, dan pencadangan secara manual.

#### NODE_ENV=production

Meskipun secara teknis tidak ada perbedaan antara development dan production di Node.js dan NestJS, praktik yang baik adalah mengatur variabel lingkungan `NODE_ENV` ke `production` saat menjalankan aplikasi Anda di lingkungan production, karena beberapa library dalam ekosistem berperilaku berbeda berdasarkan variabel ini (misalnya, mengaktifkan atau menonaktifkan output debugging).

Anda dapat mengatur variabel lingkungan `NODE_ENV` saat memulai aplikasi Anda:

```bash
$ NODE_ENV=production node dist/main.js
```

Sebagai alternatif, atur variabel tersebut di dasbor cloud provider Anda atau dasbor Mau.

#### Menjalankan aplikasi Anda

Untuk menjalankan aplikasi NestJS Anda di lingkungan production, gunakan perintah berikut:

```bash
$ node dist/main.js # Adjust this based on your entry point location
```

Perintah ini memulai aplikasi Anda, yang mendengarkan pada port yang diteruskan ke `app.listen()` (`3000` pada proyek yang baru dibuat, kecuali variabel lingkungan `PORT` diatur). Pastikan platform deployment Anda merutekan trafik ke port tersebut.

Sebagai alternatif, Anda dapat menggunakan perintah `nest start`. Perintah ini adalah wrapper di sekitar `node dist/main.js`, dengan satu perbedaan utama: ia menjalankan `nest build` sebelum memulai aplikasi, sehingga Anda tidak perlu menjalankan `npm run build` secara manual.

#### Health check

Health check sangat penting untuk memantau kesehatan dan status aplikasi NestJS Anda di lingkungan production. Dengan endpoint health check, Anda dapat secara berkala memverifikasi bahwa aplikasi Anda berjalan sebagaimana diharapkan dan menanggapi masalah sebelum menjadi kritis.

Di NestJS, Anda dapat mengimplementasikan health check dengan package **@nestjs/terminus**, yang mendukung pemeriksaan untuk koneksi database, layanan eksternal, dan indikator kustom.

Lihat bab [health check (Terminus)](/reliability/terminus) untuk mempelajari cara mengimplementasikan health check di aplikasi NestJS Anda.

#### Logging

Logging sangat penting bagi setiap aplikasi yang siap untuk production. Ini membantu Anda melacak kesalahan, memantau perilaku, dan memecahkan masalah. Di NestJS, Anda dapat mengelola logging dengan [logger bawaan](/application/logger), atau memilih library eksternal jika Anda membutuhkan fitur yang lebih canggih.

Praktik terbaik untuk logging:

- Catat error, bukan exception: Fokus pada pencatatan pesan error yang mendetail untuk mempercepat debugging dan penyelesaian masalah.
- Hindari data sensitif: Jangan pernah mencatat informasi sensitif seperti kata sandi atau token.
- Gunakan ID korelasi: Dalam sistem terdistribusi, sertakan pengidentifikasi unik (seperti ID korelasi) di dalam log Anda untuk melacak request di seluruh layanan.
- Gunakan level log: Kategorikan log berdasarkan tingkat keparahannya (misalnya, `info`, `warn`, `error`), dan nonaktifkan log debug atau verbose di lingkungan production untuk mengurangi noise.

> info **Petunjuk** Jika Anda menggunakan [AWS](https://aws.amazon.com/) (dengan [Mau](https://mau.nestjs.com/ 'Deploy Nest') atau secara langsung), pertimbangkan logging JSON agar lebih mudah mengurai dan menganalisis log Anda.

Untuk aplikasi terdistribusi, layanan logging terpusat seperti Elasticsearch, Loggly, atau Datadog sangat berguna. Alat-alat ini menawarkan agregasi log, pencarian, dan visualisasi, sehingga memudahkan pemantauan dan analisis performa serta perilaku aplikasi Anda.

#### Observability

Health check dan log memberi tahu Anda apakah aplikasi sedang berjalan; keduanya tidak memberi tahu Anda route mana yang menjadi lebih lambat setelah deploy terakhir, class mana yang paling banyak menghabiskan waktu, atau baris mana yang melempar error. Untuk itu, instrumentasikan aplikasi dengan [NestJS Observe](https://www.observe.nestjs.com/ 'NestJS Observe'), platform observability resmi kami: instal SDK `@nestjs/observe`, berikan API key, dan request, job, error, log, serta trace mulai mengalir ke dasbor tanpa perlu menyiapkan span secara manual atau menjalankan collector.

```typescript
const app = await NestFactory.create(AppModule, {
  instrument: ObserveInstrument,
});
```

Lihat bab [Observability](/observability/overview) untuk penyiapan lengkap, termasuk pemberian versi pada deployment dengan `serviceVersion` sehingga setiap rilis dibandingkan dengan rilis sebelumnya.

#### Melakukan scaling up atau out

Melakukan scaling aplikasi NestJS Anda secara efektif sangat penting untuk menangani peningkatan trafik dan memastikan performa yang optimal. Ada dua strategi utama untuk scaling: **vertical scaling** dan **horizontal scaling**. Memahami keduanya membantu Anda merancang aplikasi untuk mengelola beban secara efisien.

**Vertical scaling**, yang sering disebut sebagai "scaling up", melibatkan peningkatan sumber daya pada satu server untuk meningkatkan performanya. Ini dapat berarti menambahkan lebih banyak CPU, RAM, atau penyimpanan ke mesin Anda yang ada. Poin-poin penting yang perlu dipertimbangkan:

- Kesederhanaan: Vertical scaling umumnya lebih sederhana untuk diimplementasikan karena Anda hanya perlu meningkatkan spesifikasi server yang ada daripada mengelola banyak instance.
- Keterbatasan: Ada batas fisik seberapa jauh Anda dapat meningkatkan skala satu mesin. Setelah Anda mencapai kapasitas maksimum, Anda mungkin perlu mempertimbangkan opsi lain.
- Efektivitas biaya: Untuk aplikasi dengan trafik sedang, vertical scaling bisa hemat biaya karena mengurangi kebutuhan akan infrastruktur tambahan.

Contoh: Jika aplikasi NestJS Anda di-host pada virtual machine dan Anda melihat bahwa aplikasi berjalan lambat selama jam sibuk, Anda dapat meningkatkan VM ke instance yang lebih besar dengan lebih banyak sumber daya, biasanya dengan memilih tipe instance yang lebih besar di dasbor provider Anda.

**Horizontal scaling**, atau "scaling out", melibatkan penambahan lebih banyak server atau instance untuk mendistribusikan beban. Strategi ini banyak digunakan di lingkungan cloud dan sangat penting bagi aplikasi yang memperkirakan trafik tinggi. Manfaat dan pertimbangan:

- Peningkatan kapasitas: Dengan menambahkan lebih banyak instance aplikasi Anda, Anda dapat menangani lebih banyak pengguna secara bersamaan tanpa menurunkan performa.
- Redundansi: Kegagalan satu server tidak akan mematikan seluruh aplikasi Anda, karena trafik dapat didistribusikan ulang ke server yang tersisa.
- Load balancing: Untuk mengelola banyak instance secara efektif, gunakan load balancer (seperti Nginx atau AWS Elastic Load Balancing) untuk mendistribusikan trafik masuk secara merata di seluruh server Anda.

Contoh: Untuk aplikasi NestJS yang mengalami trafik tinggi, Anda dapat melakukan deploy beberapa instance aplikasi Anda di lingkungan cloud dan menggunakan load balancer untuk merutekan request, memastikan tidak ada satu instance pun yang menjadi bottleneck.

Teknologi kontainerisasi seperti [Docker](https://www.docker.com/) dan platform orkestrasi container seperti [Kubernetes](https://kubernetes.io/) membuat proses ini menjadi mudah. Anda juga dapat menggunakan load balancer khusus cloud seperti [AWS Elastic Load Balancing](https://aws.amazon.com/elasticloadbalancing/) atau [Azure Load Balancer](https://azure.microsoft.com/en-us/services/load-balancer/) untuk mendistribusikan trafik di seluruh instance aplikasi Anda.

> info **Petunjuk** [Mau](https://mau.nestjs.com/ 'Deploy Nest') menawarkan dukungan bawaan untuk horizontal scaling di AWS, sehingga Anda dapat melakukan deploy beberapa instance aplikasi NestJS Anda dan mengelolanya hanya dengan beberapa klik.

#### Beberapa tips lainnya

Ingatlah tips tambahan berikut saat melakukan deploy aplikasi NestJS Anda:

- **Keamanan**: Lindungi aplikasi Anda dari ancaman umum seperti SQL injection dan XSS. Lihat bab-bab dalam kategori "Security", seperti [Helmet](/security/helmet) dan [CORS](/security/cors), untuk detailnya.
- **Monitoring**: Gunakan alat monitoring seperti [Prometheus](https://prometheus.io/) atau [New Relic](https://newrelic.com/) untuk melacak performa dan kesehatan aplikasi Anda. Cloud provider dan Mau mungkin menawarkan layanan monitoring bawaan (seperti [AWS CloudWatch](https://aws.amazon.com/cloudwatch/)).
- **Jangan hardcode variabel lingkungan**: Hindari melakukan hardcode informasi sensitif seperti API key, kata sandi, atau token di dalam kode Anda. Gunakan variabel lingkungan atau secrets manager untuk menyimpan dan mengakses nilai-nilai ini dengan aman.
- **Cadangan (backup)**: Cadangkan data Anda secara rutin untuk mencegah kehilangan data jika terjadi insiden.
- **Otomatiskan deployment**: Gunakan pipeline CI/CD untuk mengotomatiskan proses deployment Anda dan memastikan konsistensi di seluruh lingkungan.
- **Rate limiting**: Implementasikan rate limiting untuk mencegah penyalahgunaan dan melindungi aplikasi Anda dari serangan DDoS. Lihat bab [rate limiting](/security/rate-limiting) untuk detailnya, atau gunakan layanan seperti [AWS WAF](https://aws.amazon.com/waf/) untuk perlindungan lanjutan.

#### Melakukan Dockerisasi pada aplikasi Anda

[Docker](https://www.docker.com/) adalah platform yang menggunakan kontainerisasi agar pengembang dapat mengemas aplikasi beserta dependensinya ke dalam unit terstandar yang disebut container. Container bersifat ringan, portabel, dan terisolasi, sehingga ideal untuk melakukan deploy aplikasi di berbagai lingkungan, mulai dari pengembangan lokal hingga production.

Manfaat melakukan Dockerisasi pada aplikasi NestJS Anda:

- Konsistensi: Docker memastikan aplikasi Anda berjalan dengan cara yang sama di mesin mana pun, menghilangkan masalah "berjalan di mesin saya".
- Isolasi: Setiap container berjalan di lingkungan terisolasinya sendiri, mencegah konflik antar dependensi.
- Skalabilitas: Anda dapat menskalakan aplikasi Anda dengan menjalankan beberapa container di mesin atau instance cloud yang berbeda.
- Portabilitas: Container berpindah antar lingkungan tanpa perubahan, sehingga Anda dapat melakukan deploy aplikasi Anda di berbagai platform.

Untuk menginstal Docker, ikuti petunjuk di [situs web Docker](https://www.docker.com/get-started). Setelah Docker terinstal, buat berkas `Dockerfile` di proyek NestJS Anda. Ini adalah berkas teks yang berisi instruksi yang digunakan Docker untuk membangun image container Anda.

Berikut adalah contoh `Dockerfile` untuk aplikasi NestJS:

```bash
# Use the official Node.js image as the base image
FROM node:24

# Set the working directory inside the container
WORKDIR /usr/src/app

# Copy package.json and package-lock.json to the working directory
COPY package*.json ./

# Install the application dependencies
RUN npm install

# Copy the rest of the application files
COPY . .

# Build the NestJS application
RUN npm run build

# Expose the application port
EXPOSE 3000

# Command to run the application
CMD ["node", "dist/main"]
```

> info **Petunjuk** Ganti `node:24` dengan versi Node.js yang digunakan proyek Anda (NestJS v12 memerlukan Node.js 20.19 atau lebih baru, atau 22.12 atau lebih baru pada lini 22.x). Anda dapat menemukan image Docker Node.js yang tersedia di [repositori resmi Docker Hub](https://hub.docker.com/_/node).

`Dockerfile` dasar ini menyiapkan lingkungan Node.js, menginstal dependensi aplikasi, melakukan build aplikasi NestJS, dan menjalankannya. Anda dapat menyesuaikannya berdasarkan kebutuhan proyek Anda (misalnya, menggunakan base image yang berbeda, mengoptimalkan proses build, atau hanya menginstal dependensi production).

Selanjutnya, buat berkas `.dockerignore` di root proyek Anda untuk menentukan berkas dan direktori mana yang harus diabaikan Docker saat membangun image:

```bash
node_modules
dist
*.log
*.md
.git
```

Berkas ini menjaga berkas yang tidak perlu tetap berada di luar image container, sehingga ukurannya tetap ringan. Dengan adanya `Dockerfile`, Anda dapat membangun image Docker Anda. Buka terminal Anda, arahkan ke direktori proyek Anda, dan jalankan perintah berikut:

```bash
docker build -t my-nestjs-app .
```

Dalam perintah ini:

- `-t my-nestjs-app`: Memberi tag pada image dengan nama `my-nestjs-app`.
- `.`: Menunjukkan direktori saat ini sebagai build context.

Setelah membangun image, jalankan sebagai container:

```bash
docker run -p 3000:3000 my-nestjs-app
```

Dalam perintah ini:

- `-p 3000:3000`: Memetakan port 3000 pada mesin host Anda ke port 3000 di dalam container.
- `my-nestjs-app`: Menentukan image yang akan dijalankan.

Aplikasi NestJS Anda seharusnya sekarang sudah berjalan di dalam container Docker.

Untuk melakukan deploy image Docker Anda ke cloud provider atau membagikannya kepada orang lain, dorong (push) image tersebut ke container registry (seperti [Docker Hub](https://hub.docker.com/), [Amazon ECR](https://aws.amazon.com/ecr/), atau [Google Artifact Registry](https://cloud.google.com/artifact-registry)).

Setelah Anda memilih registry, dorong image Anda:

```bash
docker login # Log in to your Docker registry
docker tag my-nestjs-app your-dockerhub-username/my-nestjs-app # Tag your image
docker push your-dockerhub-username/my-nestjs-app # Push your image
```

Ganti `your-dockerhub-username` dengan nama pengguna Docker Hub Anda atau URL registry yang sesuai. Setelah mendorong image Anda, Anda dapat menariknya (pull) di mesin mana pun dan menjalankannya sebagai container.

Cloud provider seperti AWS, Azure, dan Google Cloud menawarkan layanan container terkelola yang menyederhanakan proses deploy dan pengelolaan container dalam skala besar. Layanan ini menyediakan fitur seperti auto-scaling, load balancing, dan monitoring untuk aplikasi NestJS Anda di lingkungan production.

#### Deployment mudah dengan Mau

[Mau](https://mau.nestjs.com/ 'Deploy Nest') adalah platform resmi kami untuk men-deploy aplikasi NestJS di [AWS](https://aws.amazon.com/). Platform ini menangani semua yang dijelaskan pada bagian sebelumnya (penyediaan server, menghubungkan database dan broker, mengelola environment variable, scaling, monitoring, dan CI/CD), sehingga Anda tidak perlu merakitnya sendiri.

##### Melakukan deploy

Mulai NestJS v12, Nest CLI menyediakan perintah `deploy`. Jalankan dari root proyek Anda:

```bash
$ nest deploy
```

Jika Mau belum terinstal, perintah tersebut menawarkan untuk menambahkan `@nestjs/mau` sebagai dev dependency lalu melanjutkan. Opsi apa pun yang Anda berikan akan diteruskan ke `mau deploy`. Lihat [nest deploy](/cli/usages#nest-deploy) untuk detailnya.

Anda juga dapat menginstal Mau CLI secara global dan memanggilnya secara langsung. Ini adalah pilihan yang tepat untuk lingkungan CI, di mana prompt interaktif tidak tersedia:

```bash
$ npm install -g @nestjs/mau
$ mau deploy
```

Setelah deployment selesai, aplikasi Anda langsung berjalan di AWS, biasanya dalam beberapa menit sejak pertama kali dijalankan.

##### Mengapa Mau

Dengan Mau, penyediaan dan pemeliharaan infrastruktur Anda hanya memerlukan beberapa klik. Di balik layar, Mau menggunakan **Amazon Web Services** untuk memberi Anda platform yang tangguh dan andal, sembari menyembunyikan kompleksitas AWS. Anda mendapatkan keunggulan AWS tanpa harus mempelajari dan mengelola detailnya, sehingga Mau cocok untuk startup, bisnis kecil hingga menengah, perusahaan besar, dan developer mana pun yang lebih suka segera merilis produk daripada mengonfigurasi infrastruktur.

<figure><img src="https://www.mau.nestjs.com/docs/applications/dashboard.png" /></figure>

Dengan [Mau](https://mau.nestjs.com/ 'Deploy Nest'), Anda dapat:

- Men-deploy aplikasi NestJS Anda hanya dengan beberapa klik (API, microservice, dll.).
- Menyediakan **database** seperti:
  - PostgreSQL
  - MySQL
  - MongoDB (DocumentDB)
  - Redis
  - lainnya
- Menyiapkan layanan broker seperti:
  - RabbitMQ
  - Kafka
  - NATS
- Men-deploy tugas terjadwal (**CRON job**) dan background worker.
- Men-deploy fungsi lambda dan aplikasi serverless.
- Menyiapkan **pipeline CI/CD** untuk deployment otomatis.
- Dan masih banyak lagi.

##### Bagaimana Mau dipetakan ke panduan ini

Setiap topik yang dibahas sebelumnya pada bab ini memiliki padanan terkelola di Mau:

<table>
  <tr>
    <td><a href="/deployment#node_envproduction">Environment variable</a></td>
    <td>Atur <code>NODE_ENV</code> dan secret Anda di dasbor Mau alih-alih mengelolanya di server.</td>
  </tr>
  <tr>
    <td><a href="/deployment#logging">Logging</a></td>
    <td>Log dikumpulkan dan dapat dilihat di dasbor. Logging JSON sangat berguna di sini; lihat <a href="/application/logger">bab Logger</a>.</td>
  </tr>
  <tr>
    <td><a href="/deployment#scaling-up-or-out">Scaling</a></td>
    <td>Dukungan bawaan untuk scaling horizontal: jalankan beberapa instance aplikasi Anda dan kelola dari dasbor.</td>
  </tr>
  <tr>
    <td><a href="/deployment#health-checks">Health check</a></td>
    <td>Arahkan Mau ke endpoint yang Anda ekspos dengan <a href="/reliability/terminus">Terminus</a> dan instance yang tidak sehat akan ditangani untuk Anda.</td>
  </tr>
  <tr>
    <td><a href="/deployment#some-other-tips">Monitoring dan backup</a></td>
    <td>Metrik berasal dari AWS CloudWatch, dan database terkelola dicadangkan secara otomatis.</td>
  </tr>
</table>

Daftar hari ini dan [deploy dengan Mau](https://mau.nestjs.com/ 'Deploy Nest') agar aplikasi NestJS Anda berjalan di AWS dalam hitungan menit.
