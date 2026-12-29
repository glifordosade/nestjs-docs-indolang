### AI

`@nestjs/ai` membawa language model ke dalam aplikasi Nest: model didaftarkan berdasarkan nama lalu di-inject, pemanggilan dengan timeout, retry, dan fallback model, jawaban divalidasi oleh schema, serta method pada provider Anda dijadikan agent function, yang dipanggil model sebagai tool.

> info **Petunjuk** Untuk backend chatbot lengkap yang men-stream jawaban dan memanggil data milik aplikasi sebagai tool, ikuti [Build an AI chat backend in Node.js](/tutorials/ai-chat-backend).

Toko online makanan dan perlengkapan kucing menerima seratus email dukungan per hari, dan pelanggannya lebih suka bertanya kepada website tentang pesanan mereka daripada menulis email. Keduanya adalah tugas untuk language model, di dalam API pesanan: memilah sebuah email dan menyusun balasan, atau menjawab pelanggan dalam chat dengan apa yang diketahui API tentang pesanan mereka.

Package ini dibangun di atas [AI SDK](https://ai-sdk.dev) (`ai`) dan package provider-nya, sehingga model apa pun yang mereka dukung dapat digunakan: Claude, GPT, Gemini, Mistral, atau model di balik sebuah gateway. Pemanggilan model berjalan dengan kebijakan dari [`@nestjs/resilience`](/reliability/resilience). Anda menulis sebuah agent function, yaitu method dengan `@AgentFunction()`, dan model ditawari method tersebut sebagai tool: setiap pemanggilannya melewati guard, interceptor, pipe, dan exception filter yang digunakan route Anda, sebagai pengguna yang diwakili model.

Dalam bab ini, Anda akan melengkapi API pesanan toko dengan:

- Sebuah [triage](/ai/overview#structured-output) email dukungan menjadi objek bertipe, dan balasan yang disusun, dengan model yang cepat dan murah.
- [Retry, timeout, dan fallback model](/ai/models#retry-timeout-dan-fallback) di sekitar setiap pemanggilan, sebuah [budget](/ai/models#usage-biaya-dan-budget) per pemanggilan, dan catatan biaya masing-masing.
- [Agent function](/ai/tools) yang dipanggil model sebagai pelanggan yang sedang masuk, salah satunya `find-order`, yang juga dilayani oleh MCP server toko: satu method, dua konsumen.
- Sebuah [asisten chat](/ai/agents#streaming-ke-browser) yang jawabannya di-stream ke browser saat ditulis.
- Sebuah [refund agent](/ai/agents#run-agent-yang-durable) yang menunggu persetujuan tim dukungan, sebagai durable workflow.
- [Embedding](/ai/embeddings) dari deskripsi produknya, untuk pencarian yang menemukan produk berdasarkan maknanya.
- [Test](/ai/testing) yang berjalan tanpa provider model.

#### Instalasi

Instal package ini, `@nestjs/resilience` yang kebijakannya digunakan pemanggilan model, AI SDK, sebuah package provider, dan Zod, untuk schema:

```bash
$ npm i --save @nestjs/ai @nestjs/resilience ai @ai-sdk/anthropic zod
```

> info **Petunjuk** Setiap package provider `@ai-sdk/*` bekerja dengan cara yang sama: `@ai-sdk/openai`, `@ai-sdk/google`, `@ai-sdk/mistral`, `@ai-sdk/amazon-bedrock`, dan lainnya. Schema dapat berasal dari library [Standard Schema](https://standardschema.dev) apa pun yang menghasilkan JSON Schema, seperti pada `@nestjs/mcp`: Zod 4.2 atau lebih baru dan ArkType apa adanya, Valibot melalui `toStandardJsonSchema()`. Setiap versi mayor `@nestjs/ai` mendukung satu versi mayor AI SDK, yaitu `ai` 7 untuk versi ini, dan memerlukan Node.js 22 atau lebih baru, seperti AI SDK.

#### Mendaftarkan model

Impor `AiModule` di root module, dengan model yang digunakan aplikasi, berdasarkan nama. Pemanggilan yang tidak menyebut model memakai `default`:

```typescript
@@filename(app.module)
import { anthropic } from '@ai-sdk/anthropic';
import { Module } from '@nestjs/common';
import { AiModule } from '@nestjs/ai';
import { SupportModule } from './support/support.module.js';

@Module({
  imports: [
    AiModule.forRoot({
      isGlobal: true,
      models: {
        default: anthropic('claude-opus-5-5'),
        fast: {
          model: anthropic('claude-haiku-5-5'),
          fallback: 'default',
        },
      },
      defaults: { timeout: '30s', retry: { attempts: 3 } },
    }),
    SupportModule,
  ],
})
export class AppModule {}
```

Model adalah apa yang dikembalikan package provider, seperti `anthropic('claude-opus-5-5')`, atau sebuah definisi dengan itu sebagai `model` beserta pengaturannya sendiri: `fallback`, model yang dicoba saat model ini gagal, `pricing`, `timeout`, `retry`, dan pengaturan generasi seperti `maxOutputTokens`. `defaults` berlaku untuk setiap pemanggilan: di sini, satu attempt boleh memakan waktu 30 detik, dan setiap model mendapat tiga attempt. [Models](/ai/models) menjelaskan setiap pengaturan.

Package provider membaca API key dari environment, `ANTHROPIC_API_KEY` untuk `@ai-sdk/anthropic`. Untuk meneruskannya dari `ConfigService`, buat provider di dalam factory: lihat [Konfigurasi async](/ai/overview#konfigurasi-async).

`isGlobal: true` membuat setiap module aplikasi dapat meng-inject `AiService`. Tanpa itu, module tidak bersifat global: `AiService` hanya di-inject di module yang mengimpor `AiModule.forRoot()`. Untuk membagikan satu konfigurasi ke beberapa module saja, impor di module Anda sendiri yang mengekspornya, lalu impor module tersebut di tempat model dipanggil:

```typescript
@@filename(llm/llm.module)
import { anthropic } from '@ai-sdk/anthropic';
import { Module } from '@nestjs/common';
import { AiModule } from '@nestjs/ai';

@Module({
  imports: [
    AiModule.forRoot({ models: { default: anthropic('claude-opus-5-5') } }),
  ],
  exports: [AiModule],
})
export class LlmModule {}
```

#### Memanggil model

`AiService` melakukan pemanggilan. `generateText()` mengirim prompt, dengan `instructions` (system prompt), dan mengembalikan jawabannya:

```typescript
@@filename(support/replies.service)
import { Injectable } from '@nestjs/common';
import { AiService } from '@nestjs/ai';

@Injectable()
export class RepliesService {
  constructor(private readonly ai: AiService) {}

  async draft(email: string): Promise<string> {
    const { text } = await this.ai.generateText({
      model: 'fast',
      label: 'draft-reply',
      instructions:
        'Draft a short, friendly reply to the customer. ' +
        'Sign it "The Cat Store".',
      prompt: email,
      maxOutputTokens: 400,
    });
    return text;
  }
}
```

`model` menyebut salah satu model milik module, `default` jika dihilangkan, dan `label` menamai pemanggilan dalam [usage event](/ai/models#usage-biaya-dan-budget) dan dalam event kebijakannya. `prompt` adalah pesan pengguna; `messages` menerima seluruh percakapan sebagai gantinya, berupa objek `ModelMessage` milik AI SDK (lihat [Percakapan](/ai/agents#percakapan)). Hasilnya berisi lebih dari sekadar teks:

| Property | Keterangan |
| --- | --- |
| `text` | Jawabannya: teks dari pemanggilan model terakhir |
| `finishReason` | Alasan model berhenti: `'stop'`, `'length'` saat mencapai `maxOutputTokens`, atau `'tool-calls'` saat model masih meminta tool setelah `maxSteps` pemanggilan model |
| `usage` | Token dari setiap pemanggilan model, dijumlahkan: `inputTokens`, `outputTokens`, `totalTokens`, `cachedInputTokens` dan `reasoningTokens` |
| `cost` | Biaya pemanggilan, untuk model dengan `pricing` |
| `steps` | Satu per pemanggilan model, dengan teks, tool call, usage, dan attempt yang dijalani |
| `toolCalls`, `toolResults` | Tool yang dipanggil model, dengan input-nya, dan apa yang dikembalikan masing-masing atau mengapa gagal |
| `responseMessages` | Pesan assistant dan tool dari pemanggilan, untuk ditambahkan ke percakapan |
| `model` | Model yang menjawab: `name`, `provider` dan `modelId`-nya |

Pemanggilan yang menyebut model yang tidak dikonfigurasi module, agent function yang tidak ada, atau `prompt` sekaligus `messages`, ditolak dengan `AiConfigurationError` sebelum apa pun dikirim.

#### Structured output

Memilah email adalah tugas untuk `generateObject()`. Model dikirimi JSON Schema dari schema, dan jawabannya di-parse serta divalidasi oleh schema, sehingga `object` bertipe sesuai schema tersebut:

```typescript
@@filename(support/triage.service)
import { Injectable } from '@nestjs/common';
import { AiService } from '@nestjs/ai';
import * as z from 'zod';

export const Triage = z.object({
  category: z
    .enum(['shipping', 'billing', 'product', 'other'])
    .describe('What the email is about'),
  orderId: z
    .string()
    .nullable()
    .describe('The order id it mentions, such as ord_123, or null'),
  urgent: z.boolean().describe('Whether the customer needs an answer today'),
});

@Injectable()
export class TriageService {
  constructor(private readonly ai: AiService) {}

  async triage(email: string) {
    const { object } = await this.ai.generateObject({
      model: 'fast',
      label: 'triage',
      schema: Triage,
      instructions:
        'You sort the support email of a store for cat food and supplies.',
      prompt: email,
    });
    return object; // { category, orderId, urgent }
  }
}
```

Model membaca teks `.describe()`, seperti ia membaca milik agent function: jelaskan arti setiap field, dengan contoh nilai. `schemaName` dan `schemaDescription` menamai dan mendeskripsikan objek, untuk provider yang meneruskannya ke model. Selain `object`, hasilnya memiliki semua yang dimiliki hasil `generateText()`: `usage`, `cost`, `steps` dan lainnya.

Jawaban yang bukan JSON, atau tidak sesuai dengan schema, ditolak dengan `AiOutputError`, yang membawa `text` dari model. Pemanggilan ini tidak di-retry, dan tidak ada fallback model yang dicoba: model sudah menjawab.

Transform pada schema dijalankan pada jawaban, sedangkan model dikirimi JSON Schema dari sisi input-nya. Toko juga mengekstrak baris-baris invoice supplier-nya, dan menginginkan tanggal jatuh tempo sebagai `Date`; model diminta memberikan string tanggal ISO:

```typescript
@@filename(suppliers/invoices.service)
import { Injectable } from '@nestjs/common';
import { AiService } from '@nestjs/ai';
import * as z from 'zod';

const Invoice = z.object({
  number: z.string().describe('The invoice number, such as INV-2041'),
  total: z.number().describe('The total, in cents'),
  dueDate: z.iso.date().transform((value) => new Date(`${value}T00:00:00Z`)),
  lines: z.array(
    z.object({
      description: z.string(),
      amount: z.number().describe('In cents'),
    }),
  ),
});

@Injectable()
export class InvoicesService {
  constructor(private readonly ai: AiService) {}

  async extract(email: string) {
    const { object } = await this.ai.generateObject({
      label: 'invoice',
      schema: Invoice,
      schemaName: 'invoice',
      instructions: 'Extract the invoice from the email of a supplier.',
      prompt: email,
    });
    return object; // object.dueDate is a Date
  }
}
```

Pemanggilan yang sama bekerja dalam job queue, tempat toko membaca mailbox supplier-nya: kode yang memanggil model tidak berubah menurut tempat ia berjalan.

Dengan [tool](/ai/tools), model dapat mencari informasi sebelum menjawab, dan objeknya adalah jawaban dari pemanggilan model terakhir. Model yang masih memanggil tool setelah `maxSteps` pemanggilan model belum memberikan objek, sehingga pemanggilan ditolak juga dengan `AiOutputError`.

#### Konfigurasi async

`forRootAsync()` mengambil opsi dari factory, provider `useClass` atau `useExisting`. Di sini, factory membuat provider dengan API key dari `ConfigService`:

```typescript
@@filename(app.module)
import { createAnthropic } from '@ai-sdk/anthropic';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AiModule } from '@nestjs/ai';

@Module({
  imports: [
    ConfigModule.forRoot(),
    AiModule.forRootAsync({
      isGlobal: true,
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const anthropic = createAnthropic({
          apiKey: config.getOrThrow<string>('ANTHROPIC_API_KEY'),
        });
        return {
          models: {
            default: anthropic('claude-opus-5-5'),
            fast: { model: anthropic('claude-haiku-5-5'), fallback: 'default' },
          },
          defaults: { timeout: '30s' },
        };
      },
    }),
  ],
})
export class AppModule {}
```

Provider `useClass` mengimplementasikan `AiOptionsFactory`, yang `createAiOptions()`-nya mengembalikan opsi. `isGlobal` tetap berada di level atas, begitu pula `modelNames` dan `embeddingModelNames`.

`@InjectModel()` (lihat [Models](/ai/models#memanggil-ai-sdk-sendiri)) memerlukan provider untuk setiap nama model yang di-inject-nya, dan `forRootAsync()` membuatnya sebelum factory-nya dijalankan: untuk nama yang terlihat diminta oleh `@InjectModel()` saat module didefinisikan, pada class yang saat itu sudah diimpor aplikasi. Class yang dimuat belakangan, seperti milik [module yang dimuat secara lazy](/fundamentals/lazy-loading-modules), mencantumkan namanya di `modelNames: ['fast']`. Nama yang tidak dikonfigurasi oleh apa pun gagal saat startup, dengan menyebut nama class yang memintanya.

#### Satu package untuk banyak provider

Setiap package provider `@ai-sdk/*` adalah satu dependency tambahan yang harus diinstal dan dijaga sejalan dengan `ai`. Sebagian besar provider dan gateway (OpenAI, Groq, Together, Fireworks, DeepSeek, OpenRouter, LiteLLM, Ollama, vLLM dan lainnya) juga melayani API OpenAI, sehingga satu package, `@ai-sdk/openai-compatible`, dapat menjangkau semuanya:

```bash
$ npm i --save @ai-sdk/openai-compatible
```

Provider kemudian menjadi data, bukan dependency: simpan base URL, API key, dan ID model mereka di tabel database atau konfigurasi Anda, lalu bangun model di factory `forRootAsync()`:

```typescript
@@filename(app.module)
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { Module } from '@nestjs/common';
import { AiModule } from '@nestjs/ai';
import { ProvidersModule } from './providers/providers.module.js';
import { ProvidersService } from './providers/providers.service.js';

@Module({
  imports: [
    AiModule.forRootAsync({
      isGlobal: true,
      imports: [ProvidersModule],
      inject: [ProvidersService],
      useFactory: async (providers: ProvidersService) => {
        // e.g. rows of { name, baseURL, apiKey, modelId }
        const rows = await providers.findAll();
        const models = Object.fromEntries(
          rows.map((row) => [
            row.name,
            createOpenAICompatible({
              name: row.name,
              baseURL: row.baseURL,
              apiKey: row.apiKey,
            })(row.modelId),
          ]),
        );
        return { models };
      },
    }),
  ],
})
export class AppModule {}
```

Factory berjalan sekali, saat startup, sehingga baris baru berlaku saat aplikasi di-restart. Salah satu baris harus bernama `default`, untuk pemanggilan yang tidak menyebut model, dan tabel kosong membuat startup gagal. Untuk memakai baris tanpa restart, bangun model saat Anda memanggil dan teruskan sebagai `model` pemanggilan, yang [tidak memiliki pengaturan sendiri](/ai/models#pengaturan-model).

`createOpenAICompatible()` mengasumsikan sesedikit mungkin tentang sebuah server. Setel `supportsStructuredOutputs: true` untuk model yang menerima JSON schema, atau [structured output](/ai/overview#structured-output) tidak akan mengirimkan schema kepadanya, dan `includeUsage: true` untuk meminta usage pada pemanggilan yang di-stream, yang menjadi andalan [budget](/ai/models#usage-biaya-dan-budget).

Gunakan package `@ai-sdk/*` khusus saat Anda memerlukan fitur yang tidak diekspos API OpenAI, seperti prompt caching milik Anthropic atau pengaturan grounding milik Google.

#### Opsi module

| Opsi | Default | Deskripsi |
| --- | --- | --- |
| `models` | | Model, berdasarkan nama: sebuah `LanguageModel`, atau `{{ '{' }} model, ... {{ '}' }}` dengan pengaturan di bawah. Wajib kecuali `embeddingModels` menyebut sebuah model |
| `models.*.fallback` | | Nama model yang dicoba, berurutan, saat model ini gagal |
| `models.*.pricing` | | `input`, `output` dan `cachedInput`: harga per sejuta token |
| `models.*.timeout`, `retry`, `resilience` | | Kebijakan milik model itu sendiri, yang mengalahkan `defaults`, seperti pengaturan generasinya |
| `defaults.timeout` | `'60s'` | Berapa lama satu attempt boleh berjalan; `false` untuk tanpa batas |
| `defaults.retry` | 3 attempt, mulai dari `'1s'` | Opsi `RetryPolicy`: `attempts`, `backoff` (`delay`, `factor`, `maxDelay`, `jitter`, atau sebuah fungsi), `retryIf`; `false` untuk tanpa retry |
| `defaults.resilience` | | Sebuah policy, atau nama preset `ResilienceService`, sebagai pengganti `retry` dan `timeout` |
| `defaults.maxSteps` | `10` | Pemanggilan model yang dilakukan satu pemanggilan selama model meminta tool, dan satu durable run (yang default-nya sendiri adalah `25`) |
| `defaults.budget` | | `maxTokens` dan `maxCost`, per pemanggilan dan per durable run |
| `defaults.maxOutputTokens`, `temperature`, `providerOptions`, `headers` | | Diteruskan ke model |
| `onUsage` | | Dipanggil setelah setiap pemanggilan model yang menjawab |
| `embeddingModels` | | [Embedding model](/ai/embeddings), berdasarkan nama: sebuah `EmbeddingModel`, atau `{{ '{' }} model, ... {{ '}' }}` dengan pengaturan sendiri |
| `embeddingDefaults` | | [Pengaturan pemanggilan embedding](/ai/embeddings#pengaturan-embedding), yang tidak dijangkau oleh `defaults` |
| `onEmbeddingUsage` | | Dipanggil setelah setiap pemanggilan embedding yang berhasil |
| `include` | semua module | Module yang provider-nya dicari untuk agent function |
| `isGlobal` | `false` | Apakah module bersifat global. Level atas `forRootAsync()` |
| `modelNames` | | Nama model tambahan yang boleh di-inject `@InjectModel()`, untuk class yang dimuat setelah module didefinisikan. Level atas `forRootAsync()` |
| `embeddingModelNames` | | Hal yang sama untuk `@InjectEmbeddingModel()`. Level atas `forRootAsync()` |

Setiap opsi `defaults` juga merupakan opsi setiap pemanggilan, yang mengalahkannya. `timeout`, `retry`, `resilience` dan pengaturan generasi juga merupakan pengaturan pada definisi model, yang mengalahkan `defaults`.

#### Contoh

Contoh yang berfungsi tersedia [di sini](https://github.com/nestjs/ai/tree/master/sample).
