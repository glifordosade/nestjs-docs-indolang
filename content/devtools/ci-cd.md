### Integrasi CI/CD

> info **Petunjuk** Bab ini membahas integrasi Nest Devtools dengan framework Nest. Jika Anda mencari aplikasi Devtools, kunjungi situs web [Devtools](https://devtools.nestjs.com). Integrasi CI/CD tersedia pada paket **[Enterprise](https://devtools.nestjs.com/settings)**.

Penggunaan lokal sangat bagus untuk menjelajahi aplikasi Anda saat membangunnya, tetapi manfaat sebenarnya datang ketika Devtools menjadi bagian dari pipeline pengiriman Anda. Integrasi CI/CD menerbitkan snapshot graf aplikasi Anda pada setiap build. Anda mendapatkan riwayat berjalan tentang bagaimana arsitektur Anda berkembang dan, yang lebih penting, laporan otomatis pada setiap pull request yang menunjukkan secara persis apa yang berubah secara struktural. Ini adalah perbedaan antara berharap refaktor tidak merusak apa pun dan mengetahui bahwa memang tidak ada yang rusak.

Lihat mengapa berbagai tim mengandalkan integrasi CI/CD untuk mendeteksi penyimpangan arsitektur sebelum dirilis:

<figure>
  <iframe
    width="1000"
    height="565"
    src="https://www.youtube.com/embed/r5RXcBrnEQ8"
    title="YouTube video player"
    frameBorder="0"
    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
    allowFullScreen
  ></iframe>
</figure>

#### Menerbitkan graf

Pertama, hubungkan berkas bootstrap aplikasi (`main.ts`) untuk menggunakan class `GraphPublisher`, yang diekspor dari `@nestjs/devtools-integration` (lihat [ringkasan Devtools](/devtools/overview) jika Anda belum menginstalnya):

```typescript
async function bootstrap() {
  const shouldPublishGraph = process.env.PUBLISH_GRAPH === 'true';

  const app = await NestFactory.create(AppModule, {
    snapshot: true,
    preview: shouldPublishGraph,
  });

  if (shouldPublishGraph) {
    await app.init();

    const publishOptions = { ... } // NOTE: this options object will vary depending on the CI/CD provider you're using
    const graphPublisher = new GraphPublisher(app);
    await graphPublisher.publish(publishOptions);

    await app.close();
  } else {
    await app.listen(3000);
  }
}
```

Di sini, `GraphPublisher` mendorong graf ter-serialisasi Anda ke registry terpusat. `PUBLISH_GRAPH` adalah environment variable kustom yang membedakan eksekusi penerbitan CI/CD dari bootstrap aplikasi biasa. Mengatur `preview` ke `true` akan melakukan bootstrap aplikasi dalam mode pratinjau, yang berarti constructor dan lifecycle hook dari controller, enhancer, dan provider Anda tidak dieksekusi. Hal ini tidak **wajib**, tetapi membuat eksekusi CI tetap cepat dan sederhana (tidak perlu koneksi database, misalnya).

Bentuk `publishOptions` bergantung pada penyedia CI/CD Anda. Bagian di bawah ini membahas penyedia yang paling populer. Jika penyedia Anda tidak tercantum, field dasarnya sama di mana saja, sehingga Anda dapat menyesuaikan konfigurasinya dalam beberapa menit.

Setelah graf Anda berhasil diterbitkan, Anda akan melihat keluaran seperti ini di log workflow Anda:

<figure><img src="/assets/devtools/graph-published-terminal.png" /></figure>

Setiap graf yang diterbitkan muncul sebagai entri baru di halaman proyek:

<figure><img src="/assets/devtools/project.png" /></figure>

#### Laporan

Devtools menghasilkan laporan untuk setiap build, **selama** snapshot yang cocok sudah ada di registry. Jika Anda membuka pull request terhadap `master` dan graf untuk `master` sudah diterbitkan, Devtools mendeteksi perbedaannya dan membuat laporan secara otomatis. Jika tidak, belum ada yang dapat dibandingkan.

Temukan laporan Anda di halaman proyek (lihat [organisasi](https://devtools.nestjs.com/organizations)).

<figure><img src="/assets/devtools/report.png" /></figure>

Di sinilah Devtools benar-benar menunjukkan nilainya: menangkap perubahan yang lolos dari code review. Katakanlah seseorang diam-diam mengubah scope dari **provider yang bersarang dalam**. Hal itu mudah terlewat dalam diff, tetapi tidak mungkin terlewat dalam laporan. Hapus guard dari sebuah endpoint, dan hal itu langsung muncul sebagai perubahan yang terdampak. Jika pengujian integrasi atau e2e tidak mencakup route tersebut, Anda mungkin baru menyadarinya saat sudah terlambat. Devtools menangkapnya pada saat review.

Hal yang sama berlaku untuk **basis kode besar**: jadikan sebuah module bersifat global, dan Anda langsung melihat berapa banyak edge baru yang muncul pada graf, yang biasanya menjadi sinyal kuat bahwa sesuatu perlu ditinjau ulang.

Laporan juga merupakan artefak yang sangat baik untuk ditautkan dalam deskripsi pull request Anda. Alih-alih meminta reviewer percaya bahwa "ini hanya menyentuh module billing," Anda dapat mengarahkan mereka ke kumpulan node dan edge persis yang berubah, sehingga mengubah klaim arsitektur menjadi sesuatu yang dapat mereka verifikasi dalam hitungan detik.

#### Pratinjau build

Anda dapat memutar ulang setiap graf yang diterbitkan: klik **Preview** untuk melihat secara persis tampilannya pada saat itu. Saat laporan tersedia, perbedaan disorot langsung pada graf:

- node hijau mewakili elemen yang ditambahkan
- node putih terang mewakili elemen yang diperbarui
- node merah mewakili elemen yang dihapus

Berikut tampilannya:

<figure><img src="/assets/devtools/nodes-selection.png" /></figure>

Kemampuan untuk memutar balik dan membandingkan graf membuat pemecahan masalah menjadi mudah, tanpa perlu menebak-nebak apa yang berubah dan kapan. Atur agar setiap pull request (atau bahkan setiap commit) mendapatkan snapshot tersendiri di registry, sehingga Anda selalu memiliki jejak yang jelas untuk diikuti. Anggap Devtools sebagai kontrol versi yang memahami cara Nest merakit aplikasi Anda, dan dapat **menunjukkan** perbedaannya alih-alih sekadar menggambarkannya.

#### Integrasi: GitHub Actions

Buat berkas workflow baru di `.github/workflows` (misalnya, `publish-graph.yml`) dengan konten berikut:

```yaml
name: Devtools

on:
  push:
    branches:
      - master
  pull_request:
    branches:
      - '*'

jobs:
  publish:
    if: github.actor != 'dependabot[bot]'
    name: Publish graph
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '22'
          cache: 'npm'
      - name: Install dependencies
        run: npm ci
      - name: Setup Environment (PR)
        if: {{ '${{' }} github.event_name == 'pull_request' {{ '}}' }}
        shell: bash
        run: |
          echo "COMMIT_SHA={{ '${{' }} github.event.pull_request.head.sha {{ '}}' }}" >>\${GITHUB_ENV}
      - name: Setup Environment (Push)
        if: {{ '${{' }} github.event_name == 'push' {{ '}}' }}
        shell: bash
        run: |
          echo "COMMIT_SHA=\${GITHUB_SHA}" >> \${GITHUB_ENV}
      - name: Publish
        run: PUBLISH_GRAPH=true npm run start
        env:
          DEVTOOLS_API_KEY: CHANGE_THIS_TO_YOUR_API_KEY
          REPOSITORY_NAME: {{ '${{' }} github.event.repository.name {{ '}}' }}
          BRANCH_NAME: {{ '${{' }} github.head_ref || github.ref_name {{ '}}' }}
          TARGET_SHA: {{ '${{' }} github.event.pull_request.base.sha {{ '}}' }}
```

> info **Petunjuk** Untuk keamanan yang lebih baik, simpan `DEVTOOLS_API_KEY` sebagai GitHub secret alih-alih menuliskannya langsung di kode. Lihat [Membuat secret untuk repositori](https://docs.github.com/en/actions/security-guides/encrypted-secrets#creating-encrypted-secrets-for-a-repository).

Workflow ini berjalan pada setiap pull request dan pada push langsung ke `master`. Sesuaikan dengan kebutuhan proyek Anda; satu-satunya syarat adalah menyediakan environment variable yang dibutuhkan oleh `GraphPublisher`.

Sebelum workflow dapat berjalan, isi satu variabel yang tersisa: `DEVTOOLS_API_KEY`. Buat API key khusus untuk proyek Anda di **[halaman API key](https://devtools.nestjs.com/settings/manage-api-keys)**.

Terakhir, kembali ke `main.ts` dan isi objek `publishOptions` yang sebelumnya kita kosongkan:

```typescript
const publishOptions = {
  apiKey: process.env.DEVTOOLS_API_KEY,
  repository: process.env.REPOSITORY_NAME,
  owner: process.env.GITHUB_REPOSITORY_OWNER,
  sha: process.env.COMMIT_SHA,
  target: process.env.TARGET_SHA,
  trigger: process.env.GITHUB_BASE_REF ? 'pull' : 'push',
  branch: process.env.BRANCH_NAME,
};
```

Untuk pengalaman terbaik, kami juga menyarankan menginstal **aplikasi GitHub** untuk proyek Anda dengan mengklik "Integrate GitHub app" (lihat di bawah). Ini bersifat opsional, tetapi sangat bermanfaat.

<figure><img src="/assets/devtools/integrate-github-app.png" /></figure>

Setelah aplikasi terinstal, Anda dapat melihat status pratinjau dan pembuatan laporan langsung di dalam pull request:

<figure><img src="/assets/devtools/actions-preview.png" /></figure>

#### Integrasi: Gitlab Pipelines

Buat berkas `.gitlab-ci.yml` di root proyek Anda dengan definisi berikut:

```yaml
image: node:22

stages:
  - build

cache:
  key:
    files:
      - package-lock.json
  paths:
    - node_modules/

workflow:
  rules:
    - if: $CI_PIPELINE_SOURCE == "merge_request_event"
      when: always
    - if: $CI_COMMIT_BRANCH == "master" && $CI_PIPELINE_SOURCE == "push"
      when: always
    - when: never

install_dependencies:
  stage: build
  script:
    - npm ci

publish_graph:
  stage: build
  needs:
    - install_dependencies
  script: npm run start
  variables:
    PUBLISH_GRAPH: 'true'
    DEVTOOLS_API_KEY: 'CHANGE_THIS_TO_YOUR_API_KEY'
```

> info **Petunjuk** Sama seperti GitHub, kami menyarankan untuk menyimpan `DEVTOOLS_API_KEY` sebagai secret CI/CD alih-alih melakukan commit.

Pipeline ini berjalan pada setiap merge request dan pada push langsung ke `master`. Sesuaikan agar cocok dengan proyek Anda, tetapi pastikan environment variable yang dibutuhkan oleh `GraphPublisher` selalu tersedia.

Satu variabel dalam definisi ini masih memerlukan nilai sebenarnya: `DEVTOOLS_API_KEY`. Buat API key khusus untuk proyek Anda di **[halaman API key](https://devtools.nestjs.com/settings/manage-api-keys)**.

Terakhir, kembali ke `main.ts` dan isi objek `publishOptions` yang sebelumnya kita kosongkan:

```typescript
const publishOptions = {
  apiKey: process.env.DEVTOOLS_API_KEY,
  repository: process.env.CI_PROJECT_NAME,
  owner: process.env.CI_PROJECT_ROOT_NAMESPACE,
  sha: process.env.CI_COMMIT_SHA,
  target: process.env.CI_MERGE_REQUEST_DIFF_BASE_SHA,
  trigger: process.env.CI_MERGE_REQUEST_DIFF_BASE_SHA ? 'pull' : 'push',
  branch:
    process.env.CI_COMMIT_BRANCH ??
    process.env.CI_MERGE_REQUEST_SOURCE_BRANCH_NAME,
};
```

#### Tool CI/CD lainnya

Integrasi ini tidak bergantung pada GitHub atau GitLab. Yang dibutuhkan `GraphPublisher` hanyalah beberapa nilai yang mendeskripsikan build saat ini (apa yang memicunya, commit mana, branch mana), sehingga dapat bekerja dengan penyedia mana pun, termasuk [Bitbucket Pipelines](https://bitbucket.org/product/features/pipelines), [CircleCI](https://circleci.com/), dan lainnya.

Berikut adalah bentuk lengkap `publishOptions` dan apa yang diwakili setiap field, sehingga Anda dapat menghubungkan pipeline mana pun:

```typescript
const publishOptions = {
  apiKey: process.env.DEVTOOLS_API_KEY, // This is your Nest Devtools API key
  repository: '?', // This is your repository name, for example, "my-api-repository"
  owner: '?', // This is your organization/team name, for example, "nestjs" OR in case of personal projects - your username
  sha: '?', // This represents the "current" commit SHA that triggered the workflow/pipeline
  target: '?', // This represents the "target" commit SHA (e.g., the last commit SHA of the "master" branch)
  // New build will be compared to the "target" build to generate a report
  // NOTE: Some CI/CD tools don't provide you with this information so instead, you can use the "targetBranch" property.
  // NOTE: In this case, the "target" commit SHA will be automatically resolved to the last commit SHA of the "targetBranch" stored in the database.
  // targetBranch: "master",
  trigger: isPr ? 'pull' : 'push', // Depending on whether the pipeline is triggered by a pull request or a regular push commit, you should set "pull" or "push"
  branch: '?', // This is the current branch name, for example, "develop" OR "feat/my-new-feature"
};
```

Sebagian besar nilai ini tersedia di environment variable bawaan penyedia CI/CD Anda. Lihat referensi [environment variable bawaan CircleCI](https://circleci.com/docs/variables/#built-in-environment-variables) dan [variabel dan secret Bitbucket](https://support.atlassian.com/bitbucket-cloud/docs/variables-and-secrets/) sebagai titik awal.

Untuk pemicu pipeline Anda, kami merekomendasikan pengaturan berikut:

- `push`: hanya untuk branch yang mewakili lingkungan deployment, misalnya `master`, `main`, `staging`, atau `production`.
- `pull request`: selalu, atau setidaknya ketika **target branch** adalah lingkungan deployment (lihat di atas).

Kombinasi ini menjaga registry Anda tetap terisi dengan snapshot dari setiap status `master` yang dapat di-deploy, sambil tetap menghasilkan laporan pada setiap pull request yang menargetkannya. Pasangan inilah yang sejak awal membuat laporan menjadi berguna.
