### Models

Setiap pemanggilan model berjalan dengan timeout, retry, dan model fallback, yang dibangun dari pengaturan pemanggilan, model, dan module tersebut, serta melaporkan token yang digunakan beserta biayanya.

#### Pengaturan model

Sebuah model di `forRoot({{ '{' }} models {{ '}' }})` adalah `LanguageModel` dari package provider, atau sebuah definisi dengan `LanguageModel` sebagai `model`-nya beserta pengaturannya sendiri. Model Claude milik toko memiliki harganya, dan model default memiliki fallback dari provider lain:

```typescript
@@filename(app.module)
import { anthropic } from '@ai-sdk/anthropic';
import { openai } from '@ai-sdk/openai';
import { Module } from '@nestjs/common';
import { AiModule } from '@nestjs/ai';

@Module({
  imports: [
    AiModule.forRoot({
      isGlobal: true,
      models: {
        default: {
          model: anthropic('claude-opus-5-5'),
          pricing: { input: 4, output: 20, cachedInput: 0.2 },
          maxOutputTokens: 4_000,
          fallback: 'backup',
        },
        fast: {
          model: anthropic('claude-haiku-5-5'),
          pricing: { input: 0.1, output: 0.5 },
          timeout: '15s',
        },
        backup: openai('gpt-5'),
      },
      defaults: { timeout: '45s', maxOutputTokens: 1_000 },
    }),
  ],
})
export class AppModule {}
```

Setiap pengaturan ditentukan secara independen: pemanggilan, lalu definisi model, lalu `defaults` milik module. Pemanggilan ke `default` di atas dikirim dengan `maxOutputTokens: 4000`, dan pemanggilan ke `fast` atau `backup` dengan `maxOutputTokens: 1000`; pemanggilan yang menetapkan `maxOutputTokens: 200` akan mengirim nilai tersebut, model mana pun yang menjawabnya. `fast` memberi satu percobaan 15 detik, sedangkan yang lain 45 detik.

| Pengaturan | Ditetapkan pada |
| --- | --- |
| `timeout`, `retry`, `resilience` | Pemanggilan, model, `defaults` |
| `maxOutputTokens`, `temperature`, `providerOptions`, `headers` | Pemanggilan, model, `defaults` |
| `maxSteps`, `budget` | Pemanggilan, `defaults` |
| `fallback` | Pemanggilan, model |
| `pricing` | Model |
| `onUsage` | Pemanggilan, dan module: keduanya dipanggil |
| `topP`, `topK`, `seed`, `stopSequences`, `presencePenalty`, `frequencyPenalty`, `toolChoice`, `fallbackIf`, `abortSignal` | Pemanggilan |

`providerOptions` adalah opsi milik package provider itu sendiri, dengan key berupa nama provider, dan `headers` adalah header HTTP yang dikirim bersama setiap request ke provider.

Di `models`, sebuah model juga dapat berupa string id model seperti `'openai/gpt-5'`, yang dikirim AI SDK melalui [AI Gateway](https://vercel.com/docs/ai-gateway). Dalam sebuah pemanggilan, string selalu merupakan nama salah satu model milik module. Sebuah pemanggilan juga dapat menerima `LanguageModel` sebagai `model`-nya, atau dalam `fallback`-nya: ia tidak memiliki pengaturan sendiri, dan `model.name` pada hasilnya adalah `undefined`.

#### Memanggil AI SDK sendiri

Untuk memanggil AI SDK sendiri, inject model tersebut. `@InjectModel('fast')` meng-inject `LanguageModel` yang dinamai `fast`, dan `@InjectModel()` meng-inject model `default`:

```typescript
@@filename(support/summaries.service)
import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/ai';
import { generateText, type LanguageModel } from 'ai';

@Injectable()
export class SummariesService {
  constructor(@InjectModel('fast') private readonly model: LanguageModel) {}

  async summarize(thread: string): Promise<string> {
    const { text } = await generateText({
      model: this.model,
      instructions: 'Summarize the support thread in three sentences.',
      prompt: thread,
    });
    return text;
  }
}
```

Nama yang tidak dikonfigurasi oleh module akan gagal saat startup, dengan menyebutkan class yang memintanya: `SummariesService: @InjectModel('fats') asks for a model AiModule does not configure.` Model tersebut adalah `LanguageModel` milik provider apa adanya, sehingga pemanggilan yang dibuat dengannya tidak mendapatkan apa pun yang ditambahkan oleh `AiService`: tanpa timeout, model fallback, budget, atau event usage, dan menggunakan retry bawaan AI SDK (`maxRetries`, 2 secara default) sebagai pengganti policy di bawah. `AiModels` mencantumkan model yang dikonfigurasi, dengan `names()`, `has(name)`, dan `get(name)`.

#### Retry, timeout, dan fallback

Provider model bisa gagal: mereka menjawab 429 saat Anda mengirim terlalu banyak, 529 saat kelebihan beban, dan sesekali butuh satu menit untuk menjawab. Setiap pemanggilan model berjalan dengan policy dari [`@nestjs/resilience`](/reliability/resilience), yang dibangun dari tiga pengaturan:

- **`timeout`**: sebuah `TimeoutPolicy`, `'60s'` secara default, per percobaan: hingga seluruh jawaban diterima untuk `generateText()` dan `generateObject()`, hingga chunk pertama untuk `streamText()`. Waktu yang dibutuhkan tool tidak dihitung, karena model sudah menjawab saat itu. `false` menonaktifkannya.
- **`retry`**: sebuah `RetryPolicy`, dengan opsinya: `attempts` (3 secara default, termasuk percobaan pertama), `backoff` (mulai dari `'1s'`, berlipat ganda hingga `'30s'`; jitter secara default `full`, kecuali dengan `factor: 1`, yang secara default `none`) dan `retryIf`. Atur `backoff.factor` ke `1` untuk mengonfigurasi jeda tetap. Apa pun yang ditandai provider sebagai dapat di-retry akan di-retry, yaitu response 408, 409, 429, dan 5xx serta koneksi yang gagal, begitu pula timeout. Header `retry-after` dipatuhi, dan header yang meminta waktu lebih lama dari `backoff.maxDelay` akan langsung berpindah ke fallback. `retry: false` menonaktifkan retry.
- **`fallback`**: model yang dicoba, secara berurutan, setelah retry model tersebut habis, masing-masing dengan policy-nya sendiri. Sebuah pemanggilan menetapkan miliknya sendiri dengan `fallback: ['default']`, atau tanpa fallback dengan `fallback: false`, dan `fallbackIf` mempersempit kegagalan mana yang berpindah.

Saat tidak ada policy `resilience` kustom yang dipilih, sebuah pemanggilan dapat mengubah `timeout` dan `retry`-nya; ia selalu dapat menetapkan `fallback`-nya sendiri:

```typescript
const { text } = await this.ai.generateText({
  model: 'fast',
  prompt: email,
  timeout: '10s',
  retry: { attempts: 2, backoff: { delay: '500ms' } },
  fallback: ['default', 'backup'],
  // A request the provider refused (400) would be refused by the next one too
  fallbackIf: (error) =>
    !APICallError.isInstance(error) || error.statusCode !== 400,
});
```

Hanya `fallback` milik model pemanggilan itu sendiri yang diikuti: `fallback` milik model fallback tidak diikuti, sehingga pemanggilan yang harus berlanjut ke model ketiga mencantumkan keduanya, seperti di atas. `APICallError` adalah error AI SDK untuk response provider, dari `ai`. Beberapa kegagalan tidak pernah berpindah, apa pun yang dikatakan `fallbackIf`: abort dari pemanggilan, jawaban yang tidak sesuai dengan schema `generateObject()`, dan error AI SDK untuk pemanggilan yang tidak dapat dikirim, seperti prompt yang tidak valid.

Setiap fallback dicatat sebagai warning melalui `Logger` milik Nest, dengan model yang gagal, model tujuan perpindahan pemanggilan, dan penyebabnya: class error, status HTTP, dan pesannya. API key yang dicabut atau request yang ditolak tidak dapat tersembunyi di balik fallback yang berfungsi: `The model "default" failed (APICallError, 401: Invalid API key); falling back to "backup".`

Setelah sebuah chunk sampai ke browser, atau tool dari pemanggilan model telah dimulai, hasilnya sudah final: tidak ada timeout, retry, atau fallback yang menggantinya, sehingga tidak ada jawaban yang dikirim dua kali dan tidak ada tool yang berjalan dua kali.

`abortSignal` yang diberikan ke pemanggilan membatalkannya seketika, tanpa retry atau fallback, dan pemanggilan di-reject dengan alasan dari signal tersebut. Untuk menetapkan deadline tingkat pemanggilan sambil tetap mempertahankan policy bersama, berikan signal seperti `AbortSignal.timeout(10_000)`. Di dalam route yang resilient, seperti yang menggunakan `@Timeout()` dari `@nestjs/resilience`, percobaan route tersebut menghentikan pemanggilan model yang dibuatnya dengan cara yang sama.

#### Saat pemanggilan gagal

Saat setiap attempt gagal, pada setiap model yang dicoba, pemanggilan di-reject dengan `AiModelError`. `attempts`-nya mencantumkan setiap model, attempt, dan error (`ResilienceTimeoutError` untuk attempt yang kehabisan waktu), dan `cause`-nya adalah error terakhir. Error dari package ini memperluas `AiError`:

| Error | Kapan |
| --- | --- |
| `AiModelError` | Setiap attempt gagal, pada setiap model yang dicoba: `attempts`, `cause` |
| `AiOutputError` | Jawaban `generateObject()` bukan JSON atau tidak cocok dengan schema, atau model masih memanggil tool setelah `maxSteps`: `text` |
| `AiBudgetExceededError` | Pemanggilan telah menghabiskan budget-nya, sebelum pemanggilan model berikutnya: `usage`, `cost`, `limit` |
| `AiConfigurationError` | Model, agent function, atau opsi yang tidak dapat digunakan package: saat startup, atau saat pemanggilan dibuat, sebelum apa pun dikirim |
| `AiToolError` | Apa yang diberitahukan kepada model tentang pemanggilan tool yang gagal: `toolName`, nama agent function |

Route yang memanggil model menjawab `AiModelError` dengan 500, seperti error lainnya. Sebuah exception filter dapat menyatakan bahwa asisten tidak tersedia:

```typescript
@@filename(assistant/model-unavailable.filter)
import {
  Catch,
  HttpStatus,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import { AiModelError } from '@nestjs/ai';
import type { Response } from 'express';

@Catch(AiModelError)
export class ModelUnavailableFilter implements ExceptionFilter {
  catch(_error: AiModelError, host: ArgumentsHost) {
    host
      .switchToHttp()
      .getResponse<Response>()
      .status(HttpStatus.SERVICE_UNAVAILABLE)
      .json({
        statusCode: HttpStatus.SERVICE_UNAVAILABLE,
        message: 'The assistant is unavailable. Try again in a minute.',
      });
  }
}
```

#### Policy buatan Anda sendiri

`resilience` menerima sebuah policy, atau nama preset dari `ResilienceService`, sebagai pengganti policy `retry` dan `timeout` yang dihasilkan. Ia mengikuti urutan prioritas pemanggilan > model > `defaults` module; policy tingkat pemanggilan menggantikan seluruh policy model atau module. Policy yang dipilih menggantikan pengaturan `retry` dan `timeout` berprioritas lebih rendah. `retry` atau `timeout` eksplisit pada tingkat yang sama atau lebih tinggi akan melempar `AiConfigurationError` sebelum request ke provider; nilai `false` eksplisit juga dihitung sebagai pengaturan. Pemeriksaan ini mencakup model tempat pemanggilan dimulai: model fallback dengan `resilience`-nya sendiri mempertahankan policy tersebut, dan `retry` serta `timeout` dari pemanggilan tidak berlaku untuknya. Model fallback tetap dicoba di sekitar policy, sehingga pemanggilan ke model yang breaker-nya terbuka akan lanjut ke model berikutnya:

```typescript
@@filename(app.module)
import { anthropic } from '@ai-sdk/anthropic';
import { openai } from '@ai-sdk/openai';
import { Module } from '@nestjs/common';
import { AiModule } from '@nestjs/ai';
import { ResilienceModule } from '@nestjs/resilience';

@Module({
  imports: [
    ResilienceModule.forRoot({
      presets: {
        anthropic: {
          retry: { attempts: 3 },
          timeout: '30s',
          circuitBreaker: { name: 'anthropic', failureRateThreshold: 50 },
        },
      },
    }),
    AiModule.forRoot({
      isGlobal: true,
      models: {
        default: {
          model: anthropic('claude-opus-5-5'),
          resilience: 'anthropic',
          fallback: 'backup',
        },
        backup: openai('gpt-5'),
      },
    }),
  ],
})
export class AppModule {}
```

Preset tanpa `timeout` membiarkan pemanggilan model tanpa timeout, dan retry-nya menghormati `retry-after` hanya jika `backoff`-nya melakukannya. Penolakan dari policy semacam itu (`CircuitOpenError`, `BulkheadFullError`) yang tidak diambil oleh fallback mana pun sampai ke pemanggil apa adanya: sebuah error dari `@nestjs/resilience`, yang dijawab `ResilienceModule` dengan 503 pada route HTTP. Menyebut preset tanpa mengimpor `ResilienceModule` gagal dengan `AiConfigurationError`.

Policy tersebut mempublikasikan event dari `@nestjs/resilience` pada diagnostics channel `nestjs:resilience:<type>`: `retry`, `timeout`, dan `fallback`, dinamai sesuai model (`ai:fast retry`, `ai:fast fallback`), dengan `label` pemanggilan sebagai `source`-nya (`AiService` untuk pemanggilan tanpa label). Untuk mencatat log retry dari setiap pemanggilan model:

```typescript
@@filename(main)
import { subscribe } from 'node:diagnostics_channel';
import { Logger } from '@nestjs/common';
import type { ResilienceRetryEvent } from '@nestjs/resilience';

const logger = new Logger('Models');

subscribe('nestjs:resilience:retry', (message) => {
  const event = message as ResilienceRetryEvent;
  logger.warn(
    `${event.source}: attempt ${event.attempt} of ${event.policy} failed, ` +
      `retrying in ${Math.round(event.delayMs)} ms`,
  );
});
```

#### Usage, biaya, dan budget

Setiap pemanggilan model yang menjawab memancarkan usage event. Dengan `pricing` milik model, dalam satuan pilihan Anda per sejuta token, event tersebut juga memiliki `cost`, dalam satuan yang sama. `onUsage` menerimanya:

```typescript
@@filename(app.module)
import { anthropic } from '@ai-sdk/anthropic';
import { Logger, Module } from '@nestjs/common';
import { AiModule } from '@nestjs/ai';

const usage = new Logger('Usage');

@Module({
  imports: [
    AiModule.forRoot({
      isGlobal: true,
      models: {
        // US dollars per million tokens
        default: {
          model: anthropic('claude-opus-5-5'),
          pricing: { input: 4, output: 20, cachedInput: 0.2 },
        },
      },
      onUsage: (event) =>
        usage.log(
          `${event.label ?? 'call'} on ${event.model.name}: ` +
            `${event.usage.totalTokens} tokens, $${event.cost?.toFixed(4)}`,
        ),
    }),
  ],
})
export class AppModule {}
```

| Property | Keterangan |
| --- | --- |
| `label` | `label` pemanggilan, untuk membedakan pemanggilan |
| `model` | Model yang menjawab: `name`, `provider`, `modelId` |
| `step`, `attempt` | Step pemanggilan model dalam pemanggilan (mulai dari 0), dan attempt model ini untuknya (mulai dari 1) |
| `fallback`, `stream` | Apakah model fallback yang menjawab, dan apakah pemanggilan di-stream |
| `usage` | `inputTokens` (termasuk yang di-cache), `outputTokens`, `totalTokens`, `cachedInputTokens`, `reasoningTokens` |
| `cost` | Input token yang tidak dibaca dari cache dengan harga `input`, yang di-cache dengan `cachedInput` (default: `input`), dan output token dengan `output`; `undefined` tanpa `pricing` |
| `durationMs`, `finishReason` | Berapa lama pemanggilan model berlangsung, dan mengapa model berhenti |

Sebuah pemanggilan juga dapat memiliki `onUsage` sendiri, yang dipanggil setelah milik module. Apa pun yang dilempar listener akan dicatat di log, dan tidak pernah menggagalkan pemanggilan. Store menghitung token asisten per pelanggan:

```typescript
const { text } = await this.ai.generateText({
  label: 'assistant',
  prompt: question,
  onUsage: (event) =>
    this.metering.record(customerId, event.usage.totalTokens, event.cost),
});
```

`budget` membatasi satu pemanggilan: `maxTokens` dan `maxCost`, atas seluruh pemanggilan modelnya. Pemanggilan yang menggunakan tool membuat beberapa pemanggilan model, dan budget diperiksa sebelum masing-masing: pemanggilan yang telah menghabiskannya di-reject, sebelum pemanggilan model berikutnya, dengan `AiBudgetExceededError`, yang membawa apa yang telah dihabiskan (`usage`, `cost`) dan `limit`. Pemeriksaan tidak dapat menghentikan pemanggilan model di tengah jalan, sehingga pemanggilan terakhir dapat membuat total melebihi budget. Model tanpa `pricing` dihitung gratis. `defaults.budget` menerapkan budget ke setiap pemanggilan:

```typescript
const { object } = await this.ai.generateObject({
  model: 'fast',
  schema: Triage,
  prompt: email,
  tools: ['find-order'],
  budget: { maxTokens: 20_000, maxCost: 0.01 },
});
```

> info **Petunjuk** Sejak `@nestjs/observe` 0.3.20, [NestJS Observe](/observability/overview) merekam model dan token dari setiap pemanggilan model pada outbound span-nya, seperti pada pemanggilan AI SDK lainnya: lihat [Model calls](/observability/sdk#pemanggilan-model). Model yang dinamai dengan gateway id, seperti `'openai/gpt-5'`, dipanggil melalui host AI Gateway, `ai-gateway.vercel.sh`: tambahkan ke `outgoing.llm.hosts` agar Observe juga membaca pemanggilan tersebut.
