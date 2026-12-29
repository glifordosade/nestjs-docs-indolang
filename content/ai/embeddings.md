### Embeddings

Sebuah embedding model mengubah teks menjadi vektor, sehingga aplikasi dapat membandingkan teks berdasarkan maknanya: `AiService` memanggil embedding model yang didaftarkan dengan nama, lengkap dengan timeout, retry, dan usage event, seperti saat memanggil language model.

Seorang pelanggan toko mencari "kucing saya tidak mau makan", dan pencarian tidak menemukan apa pun: tidak ada produk yang berkata demikian, dan produk yang mereka inginkan adalah "gentle appetite support for picky eaters". Jika dibandingkan sebagai vektor, keduanya saling berdekatan. Toko meng-embed deskripsi produknya satu kali, menyimpan vektornya di samping produk, dan meng-embed setiap pencarian saat masuk.

Package ini berhenti pada vektor. Aplikasi Anda menyimpannya, di PostgreSQL dengan `pgvector` atau di vector database, dan memecah dokumen panjang menjadi chunk jika diperlukan.

#### Mendaftarkan model

Embedding model memiliki registry tersendiri, `embeddingModels`, di samping `models`. Model milik toko berasal dari OpenAI, melalui package provider-nya:

```bash
$ npm i --save @ai-sdk/openai
```

```typescript
@@filename(app.module)
import { anthropic } from '@ai-sdk/anthropic';
import { openai } from '@ai-sdk/openai';
import { Module } from '@nestjs/common';
import { AiModule } from '@nestjs/ai';
import { CatalogModule } from './catalog/catalog.module.js';

@Module({
  imports: [
    AiModule.forRoot({
      isGlobal: true,
      models: { default: anthropic('claude-opus-5-5') },
      embeddingModels: {
        default: openai.embeddingModel('text-embedding-3-small'),
      },
    }),
    CatalogModule,
  ],
})
export class AppModule {}
```

Sebuah embedding model adalah apa yang dikembalikan oleh package provider, seperti di atas, atau sebuah definisi dengan model tersebut sebagai `model` dan [pengaturannya sendiri](/ai/embeddings#pengaturan-embedding). Sebuah string model id, seperti `'openai/text-embedding-3-small'`, dikirim melalui [AI Gateway](https://vercel.com/docs/ai-gateway), seperti pada `models`.

Pemanggilan yang tidak menyebutkan model menggunakan `default`, dan model pertama yang didaftarkan tidak pernah dipilih sebagai penggantinya. Kedua registry tidak berbagi nama: `default` di atas adalah satu model untuk `generateText()` dan model lain untuk `embed()`. Aplikasi yang hanya melakukan embedding tidak menyertakan `models`, dan aplikasi tanpa model di keduanya akan gagal saat startup.

#### Memanggil embedding model

`embed()` meng-embed satu teks, dan `embedMany()` meng-embed daftar teks:

```typescript
@@filename(catalog/search.service)
import { Injectable } from '@nestjs/common';
import { AiService } from '@nestjs/ai';
import { ProductsRepository, type Product } from './products.repository.js';

@Injectable()
export class SearchService {
  constructor(
    private readonly ai: AiService,
    private readonly products: ProductsRepository,
  ) {}

  async index(products: Product[]): Promise<void> {
    const { embeddings } = await this.ai.embedMany({
      label: 'index-products',
      values: products.map((product) => product.description),
    });
    await this.products.saveEmbeddings(products, embeddings);
  }

  async search(query: string): Promise<Product[]> {
    const { embedding } = await this.ai.embed({
      label: 'search-products',
      value: query,
    });
    return this.products.findNearest(embedding, 10);
  }
}
```

`model` menyebutkan salah satu dari `embeddingModels`, `default` jika dihilangkan, dan `label` menamai pemanggilan dalam [usage event](/ai/embeddings#usage-dan-biaya) dan dalam event dari policy-nya. Sebuah pemanggilan juga dapat menerima `EmbeddingModel` sebagai `model`-nya: model itu tidak memiliki pengaturan sendiri, dan `model.name` pada hasilnya adalah `undefined`. Hasilnya berisi lebih dari sekadar vektor:

| Property | Keterangan |
| --- | --- |
| `embedding`, `embeddings` | Vektor dari `embed()`, dan vektor-vektor dari `embedMany()`, sesuai urutan `values` |
| `value`, `values` | Teks yang di-embed |
| `usage` | Token yang dilaporkan provider, dijumlahkan dari seluruh request-nya: `tokens` |
| `cost` | Biaya pemanggilan, untuk model dengan `pricing` |
| `attempts` | Request provider yang dilakukan pemanggilan, termasuk retry |
| `model` | Model yang menjawab: `name`, `provider`, dan `modelId`-nya |
| `warnings`, `providerMetadata` | Apa yang ditambahkan provider pada jawabannya |
| `response`, `responses` | HTTP response provider untuk `embed()`, dan satu untuk setiap request dari `embedMany()` |

Nilai yang bukan string, atau model yang tidak dikonfigurasi oleh module, akan ditolak dengan `AiConfigurationError` sebelum apa pun dikirim.

Untuk membandingkan dua vektor di memori, `cosineSimilarity()` dari `ai` menerima keduanya dan menghasilkan angka dari -1 sampai 1. Di atas beberapa ratus teks, biarkan database mencari yang terdekat, dengan sebuah index.

#### Pengaturan embedding

Sebuah definisi memberi model pengaturannya sendiri, dan `embeddingDefaults` menerapkan pengaturan pada setiap pemanggilan embedding. Setiap pengaturan di-resolve secara independen: pemanggilan, lalu definisi model, lalu `embeddingDefaults`:

```typescript
@@filename(app.module)
import { openai } from '@ai-sdk/openai';
import { Module } from '@nestjs/common';
import { AiModule } from '@nestjs/ai';

@Module({
  imports: [
    AiModule.forRoot({
      isGlobal: true,
      embeddingModels: {
        default: openai.embeddingModel('text-embedding-3-small'),
        documents: {
          model: openai.embeddingModel('text-embedding-3-large'),
          providerOptions: { openai: { dimensions: 1024 } },
          maxParallelCalls: 2,
        },
      },
      embeddingDefaults: { timeout: '30s', retry: { attempts: 5 } },
    }),
  ],
})
export class AppModule {}
```

| Pengaturan | Ditetapkan pada |
| --- | --- |
| `timeout`, `retry`, `resilience` | Pemanggilan, model, `embeddingDefaults` |
| `maxParallelCalls`, `providerOptions`, `headers` | Pemanggilan, model, `embeddingDefaults` |
| `pricing` | Model |
| `onEmbeddingUsage` | Pemanggilan, dan module: keduanya dipanggil |
| `abortSignal`, `label` | Pemanggilan |

`defaults` milik module diperuntukkan bagi language model, dan tidak ada yang berpengaruh pada pemanggilan embedding: bukan timeout, header, maupun provider option-nya. `budget` dan `fallback` hanya merupakan pengaturan language model.

`providerOptions` adalah opsi milik package provider, dengan kunci berupa nama provider, dan `headers` adalah HTTP header yang dikirim bersama setiap request ke provider. Jumlah dimensi sebuah vektor adalah salah satu opsi tersebut, untuk model yang memungkinkan Anda memilihnya, seperti `documents` di atas.

#### Batch

`embedMany()` menerima sebanyak apa pun value yang Anda miliki. AI SDK membaginya menjadi request provider, dengan jumlah value di setiap request sebanyak yang diizinkan provider, dan mengirim `maxParallelCalls` request sekaligus: 4 secara default, atau satu per satu untuk model yang tidak dapat menerima pemanggilan paralel. Request mana pun yang menjawab lebih dulu, `embeddings` tetap mengikuti urutan `values`.

#### Retry, timeout, dan pembatalan

Setiap request provider berjalan di bawah policy dari [`@nestjs/resilience`](/reliability/resilience), yang dibangun dari pengaturan yang sama dengan [milik language model](/ai/models#retry-timeout-dan-fallback): `timeout`, `'60s'` secara default, dan `retry`, 3 percobaan secara default, yang mengulang apa yang ditandai provider sebagai dapat diulang serta timeout, dan menghormati header `retry-after`.

Policy tersebut berlaku untuk setiap request, bukan untuk seluruh pemanggilan. `timeout` adalah lama waktu yang boleh dipakai satu request, sehingga pemanggilan dengan 20.000 value dapat berjalan selama yang diperlukan, dan request yang gagal diulang sendiri, tanpa mengirim ulang yang lain.

Ketika sebuah request kehabisan percobaan, pemanggilan ditolak dengan [`AiModelError`](/ai/models#saat-pemanggilan-gagal), yang `attempts`-nya milik request tersebut, dan request yang masih berjalan dibatalkan. `embedMany()` mengembalikan semua vektor atau tidak sama sekali, sehingga apa yang telah di-embed oleh request yang selesai ikut hilang. Untuk menyimpan progres pekerjaan besar, kirim dalam kelompok dan simpan masing-masing, dalam sebuah queue job atau satu langkah dari [workflow](/reliability/workflows):

```typescript
const GROUP_SIZE = 500;

for (let start = 0; start < products.length; start += GROUP_SIZE) {
  await this.search.index(products.slice(start, start + GROUP_SIZE));
}
```

`abortSignal` yang diberikan pada pemanggilan membatalkan request yang sedang berjalan dan backoff dari sebuah retry, dan pemanggilan ditolak dengan alasan dari signal tersebut. Karena `timeout` mencakup satu request, ini juga cara untuk memberi batas waktu pada seluruh pemanggilan:

```typescript
const { embeddings } = await this.ai.embedMany({
  values: descriptions,
  abortSignal: AbortSignal.timeout(300_000),
});
```

Di dalam route yang resilient, seperti route dengan `@Timeout()` dari `@nestjs/resilience`, percobaan route tersebut menghentikan request dengan cara yang sama.

Pemanggilan embedding tidak memiliki fallback model. Vektor dari model yang berbeda tidak dapat dibandingkan, bahkan ketika jumlah dimensinya sama, sehingga search index yang ditulis dengan satu model tidak dapat dibaca dengan model lain.

#### Policy buatan Anda sendiri

`resilience` menerima sebuah policy, atau nama preset dari `ResilienceService`, sebagai pengganti `retry` dan `timeout`, seperti pada [language model](/ai/models#policy-buatan-anda-sendiri). Policy ini berjalan di sekitar setiap request provider, sehingga outbound rate limit atau bulkhead menghitung request, di seluruh pemanggilan yang menggunakannya bersama. Toko menjaga request embedding-nya tetap dalam kuota di provider:

```typescript
@@filename(app.module)
import { openai } from '@ai-sdk/openai';
import { Module } from '@nestjs/common';
import { AiModule } from '@nestjs/ai';
import { ResilienceModule } from '@nestjs/resilience';

@Module({
  imports: [
    ResilienceModule.forRoot({
      presets: {
        embeddings: {
          retry: { attempts: 3 },
          timeout: '30s',
          outboundRateLimit: { limit: 3_000, interval: '1m', maxWait: '1m' },
        },
      },
    }),
    AiModule.forRoot({
      isGlobal: true,
      embeddingModels: {
        default: {
          model: openai.embeddingModel('text-embedding-3-small'),
          resilience: 'embeddings',
        },
      },
    }),
  ],
})
export class AppModule {}
```

Berikan ruang pada policy semacam itu agar request dari sebuah pemanggilan dapat menunggu. Request yang tidak mendapat token akan menolak seluruh pemanggilan dengan `OutboundRateLimitError` setelah menunggu selama `maxWait`, yang secara default 0, dan request yang menemui bulkhead penuh akan menolaknya dengan `BulkheadFullError` kecuali bulkhead memiliki `maxQueue` untuk menampungnya.

Policy mempublikasikan event dari `@nestjs/resilience` pada channel diagnostics `nestjs:resilience:<type>`, dinamai sesuai model (`ai:embedding:default retry`), dengan `label` pemanggilan sebagai `source`-nya.

#### Usage dan biaya

Pemanggilan yang berhasil memancarkan satu usage event, dengan token yang dilaporkan oleh request-nya. Dengan `pricing` pada model, yaitu harganya per sejuta token input dalam satuan pilihan Anda, event tersebut juga memiliki `cost`, dalam satuan yang sama. `onEmbeddingUsage` menerimanya:

```typescript
@@filename(app.module)
import { openai } from '@ai-sdk/openai';
import { Logger, Module } from '@nestjs/common';
import { AiModule } from '@nestjs/ai';

const usage = new Logger('Embeddings');

@Module({
  imports: [
    AiModule.forRoot({
      isGlobal: true,
      embeddingModels: {
        default: {
          model: openai.embeddingModel('text-embedding-3-small'),
          // Your provider's price, per million input tokens
          pricing: { input: 0.02 },
        },
      },
      onEmbeddingUsage: (event) =>
        usage.log(
          `${event.label ?? 'call'}: ${event.inputCount} values, ` +
            `${event.usage.tokens} tokens, $${event.cost?.toFixed(6)}`,
        ),
    }),
  ],
})
export class AppModule {}
```

| Property | Keterangan |
| --- | --- |
| `operation` | `'embed'` atau `'embedMany'` |
| `label` | `label` pemanggilan, untuk membedakan pemanggilan |
| `model` | Model yang menjawab: `name`, `provider`, `modelId` |
| `inputCount` | Jumlah value yang di-embed oleh pemanggilan |
| `usage` | Token yang dilaporkan provider: `tokens` |
| `attempts` | Request provider yang dilakukan pemanggilan, termasuk retry |
| `durationMs` | Lama pemanggilan, beserta retry dan backoff-nya |
| `cost` | Token dikalikan `pricing.input`; `undefined` tanpa `pricing` |

Sebuah pemanggilan juga dapat memiliki `onEmbeddingUsage` sendiri, yang dipanggil setelah milik module. `onUsage` diperuntukkan bagi language model, dan tidak dipanggil. Apa pun yang di-throw oleh listener akan dicatat di log, dan tidak pernah menggagalkan pemanggilan. Event tidak membawa teks maupun vektor, sehingga aman untuk dicatat di log.

Event ini bukan buku besar penagihan: provider dapat menagih request yang timeout, dan pemanggilan yang gagal tidak memancarkan apa pun, bahkan untuk request yang telah diselesaikannya.

#### Memanggil AI SDK sendiri

Untuk memanggil AI SDK sendiri, inject modelnya. `@InjectEmbeddingModel('documents')` meng-inject `EmbeddingModel` yang dinamai `documents`, dan `@InjectEmbeddingModel()` meng-inject yang `default`:

```typescript
@@filename(catalog/documents.service)
import { Injectable } from '@nestjs/common';
import { InjectEmbeddingModel } from '@nestjs/ai';
import { embed, type EmbeddingModel } from 'ai';

@Injectable()
export class DocumentsService {
  constructor(
    @InjectEmbeddingModel('documents')
    private readonly model: EmbeddingModel,
  ) {}

  async vectorOf(text: string): Promise<number[]> {
    const { embedding } = await embed({ model: this.model, value: text });
    return embedding;
  }
}
```

Nama yang tidak dikonfigurasi oleh module akan gagal saat startup, dengan menyebutkan class yang memintanya. Model tersebut adalah `EmbeddingModel` milik provider apa adanya, sehingga pemanggilan yang dilakukan dengannya tidak mendapatkan apa pun yang ditambahkan `AiService`: tanpa policy atau usage event, dan hanya dengan retry bawaan AI SDK (`maxRetries`, 2 secara default). `AiEmbeddingModels` mendaftar model yang dikonfigurasi, dengan `names()`, `has(name)`, dan `get(name)`.

Di bawah `forRootAsync()`, factory-nya mengembalikan `embeddingModels` seperti mengembalikan `models`, dan `@InjectEmbeddingModel()` memerlukan apa yang [dibutuhkan `@InjectModel()`](/ai/overview#konfigurasi-async): class yang dimuat setelah module didefinisikan mendaftar namanya di `embeddingModelNames`, pada level teratas.

> info **Petunjuk** [Testing](/ai/testing#testing-embeddings) menjelaskan `FakeEmbeddingModel`, sebuah embedding model untuk pengujian yang tidak memanggil provider apa pun.
