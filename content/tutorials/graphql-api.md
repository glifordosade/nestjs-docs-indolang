### Membangun API GraphQL di Node.js

Bangun API GraphQL di Node.js dan TypeScript dengan NestJS, Apollo, dan PostgreSQL: resolver ter-batch, proses masuk, kode error, dan subscription.

API ini melayani sebuah blog: pengguna menulis postingan, menyimpannya sebagai draf hingga dipublikasikan, dan mengomentari postingan satu sama lain. Server GraphQL untuk itu hanya butuh beberapa menit untuk dimulai, dan sebagian besar contoh berhenti di situ. Tutorial ini membahas hal-hal yang sering terlewat: query N+1 yang disebabkan oleh field bersarang, draf yang bocor melalui field yang tidak terpikirkan, error yang tidak bisa dibedakan oleh klien, dan WebSocket yang melewati pemeriksaan yang didapatkan setiap request HTTP.

Di akhir tutorial, API ini akan:

- Menghasilkan schema-nya dari class TypeScript ([code first](/graphql/quick-start#code-first)), disajikan oleh Apollo Server pada Node adapter.
- Menyimpan pengguna, postingan, dan komentar di PostgreSQL melalui [Drizzle](/data/drizzle), dan melakukan paginasi postingan dengan cursor.
- Memuat field bersarang secara batch, sehingga jumlah query SQL tidak bertambah seiring panjang daftar.
- Memasukkan pengguna dengan mutation dan [`@nestjs/authentication`](/security/authentication): access token, serta refresh token yang berotasi.
- Menampilkan draf hanya kepada penulisnya, melalui setiap jalur, dan alamat email hanya kepada pemiliknya.
- Menjawab dengan kode yang dapat ditindaklanjuti oleh klien (`UNAUTHENTICATED`, `FORBIDDEN`, `BAD_USER_INPUT`, `NOT_FOUND`), dan menyembunyikan error yang tidak terduga di produksi.
- Mengirim komentar baru ke subscriber yang sudah masuk melalui `graphql-ws`.
- Membuktikannya dalam pengujian terhadap PostgreSQL, melalui HTTP dan WebSocket sungguhan.

Berikut adalah operasi-operasi tersebut, dan bagian yang menambahkan masing-masing:

| Operasi | Bagian |
| --- | --- |
| `posts`, `post`, `createPost`, `updatePost`, `publishPost`, `addComment` | [Baca dan tulis postingan](/tutorials/graphql-api#baca-dan-tulis-post) |
| `Post.author`, `Post.comments`, `User.posts`, `User.email`, `me` | [Batch field bersarang dengan DataLoader](/tutorials/graphql-api#batch-field-bersarang-dengan-dataloader) |
| `signUp`, `signIn`, `refreshToken` | [Masukkan pengguna dengan mutation](/tutorials/graphql-api#masuk-menggunakan-mutation) |
| `commentAdded` | [Kirim komentar baru dengan subscription](/tutorials/graphql-api#kirim-komentar-baru-dengan-subscription) |

> info **Petunjuk** Aplikasi yang sudah selesai tersedia di GitHub sebagai [nestjs/example-graphql-api](https://github.com/nestjs/example-graphql-api), lengkap dengan pengujian dan workflow CI.

Anda memerlukan Node.js 22.18 atau lebih baru, yang menjalankan TypeScript skrip subscription secara langsung dan memiliki klien WebSocket bawaan, serta Docker untuk menjalankan PostgreSQL secara lokal.

#### Buat proyek

Buat proyek dengan [Nest CLI](/cli/overview). `--minimal` menghasilkan aplikasi yang kodenya berada dalam satu berkas, yang akan digantikan oleh tutorial ini. Opsi ini juga memasang [NestJS Observe SDK](/observability/sdk), `@nestjs/observe`, dan menghubungkannya ke berkas tersebut; berkas-berkas aplikasi sendiri tetap mempertahankannya:

```bash
$ npm i -g @nestjs/cli
$ nest new blog-api --minimal
$ cd blog-api
```

Pasang [Node adapter](/http/performance#node-adapter) sebagai pengganti Express, package GraphQL, DataLoader, class-validator, serta package untuk konfigurasi, basis data, proses masuk, dan rate limiting:

```bash
$ npm uninstall @nestjs/platform-express @types/express
$ npm i --save @nestjs/platform-node @nestjs/graphql @nestjs/apollo @apollo/server @as-integrations/express5 graphql graphql-ws graphql-subscriptions dataloader class-validator class-transformer zod @nestjs/config @nestjs/drizzle drizzle-orm@rc pg @nestjs/authentication @nestjs/throttler
$ npm i --save-dev drizzle-kit@rc @types/pg @nestjs/testing vitest vite
```

Driver Apollo melayani GraphQL melalui integrasi Express milik Apollo Server pada Node adapter juga, yang request dan response-nya memiliki API Express: tanpa `@as-integrations/express5`, aplikasi berhenti saat startup dengan `The "@as-integrations/express5" package is missing`. `@nestjs/graphql` sudah bergantung pada `graphql-ws`; pengujian dan sebuah skrip mengimpor kliennya.

Hapus `src/main.ts`: [Rakit aplikasi](/tutorials/graphql-api#rakit-aplikasi) akan menulis yang baru. Jalankan PostgreSQL di dalam container:

```bash
$ docker run -d --name blog-db -e POSTGRES_PASSWORD=blog -e POSTGRES_DB=blog -p 5432:5432 postgres:17
```

Buat berkas `.env` di direktori root proyek, yang dibaca oleh `ConfigModule` dan `drizzle-kit`:

```bash
DATABASE_URL=postgres://postgres:blog@localhost:5432/blog
# Generate with: openssl rand -base64 32
JWT_SECRET=
```

Konfigurasi berupa schema Zod, yang divalidasi oleh `ConfigModule` saat startup, seperti pada [tutorial lainnya](/tutorials/rest-api-jwt-authentication#menyimpan-catatan-di-postgresql). Aplikasi menolak berjalan ketika ada variabel yang hilang atau formatnya salah:

```typescript
@@filename(src/config)
import { z } from 'zod';

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(3000),
  DATABASE_URL: z.url(),
  // Signs the access tokens: at least 32 bytes.
  JWT_SECRET: z.string().min(32),
  // The browser origins allowed to call the API, comma-separated. None by default.
  CORS_ORIGINS: z
    .string()
    .default('')
    .transform((value) => value.split(',').map((origin) => origin.trim()).filter(Boolean))
    .pipe(z.array(z.url())),
});

export type Env = z.infer<typeof envSchema>;
```

#### Simpan blog di PostgreSQL

Tabel-tabelnya, dalam bahasa schema Drizzle. `refresh_tokens` adalah tempat `@nestjs/authentication` menyimpan refresh token, seperti di [tutorial 1](/tutorials/rest-api-jwt-authentication#menyimpan-refresh-token):

```typescript
@@filename(src/database/schema)
import { boolean, index, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

// Milliseconds, like a JavaScript Date: a cursor holds the exact value it compares with.
const at = (name: string) => timestamp(name, { withTimezone: true, mode: 'date', precision: 3 });

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  name: text('name').notNull(),
  passwordHash: text('password_hash').notNull(),
  createdAt: at('created_at').notNull().defaultNow(),
});

export const posts = pgTable(
  'posts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    authorId: uuid('author_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    body: text('body').notNull(),
    // Null while the post is a draft.
    publishedAt: at('published_at'),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (table) => [
    // The published list, newest first, with the id as the tiebreaker.
    index('posts_published_at_id_idx').on(table.publishedAt.desc(), table.id.desc()),
    index('posts_author_id_created_at_idx').on(table.authorId, table.createdAt),
  ],
);

export const comments = pgTable(
  'comments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    postId: uuid('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    authorId: uuid('author_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    body: text('body').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (table) => [index('comments_post_id_created_at_idx').on(table.postId, table.createdAt)],
);

// What @nestjs/authentication keeps for refresh tokens, stored by their SHA-256.
export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: text('id').primaryKey(),
    familyId: text('family_id').notNull(),
    userId: text('user_id').notNull(),
    createdAt: at('created_at').notNull(),
    expiresAt: at('expires_at').notNull(),
    familyExpiresAt: at('family_expires_at').notNull(),
    usedAt: at('used_at'),
    // A family is revoked when any of its tokens is.
    revoked: boolean('revoked').notNull().default(false),
    claims: jsonb('claims').$type<Record<string, unknown>>(),
  },
  (table) => [
    index('refresh_tokens_family_id_idx').on(table.familyId),
    index('refresh_tokens_user_id_idx').on(table.userId),
    index('refresh_tokens_family_expires_at_idx').on(table.familyExpiresAt),
  ],
);

export type UserRow = typeof users.$inferSelect;
export type PostRow = typeof posts.$inferSelect;
export type CommentRow = typeof comments.$inferSelect;
```

Draf adalah postingan tanpa `publishedAt`. PostgreSQL menyimpan mikrodetik secara default, dan `Date` JavaScript menyimpan milidetik, sehingga timestamp memiliki presisi 3: cursor pun menyimpan persis nilai yang dibandingkan dengannya. Tambahkan `drizzle.config.ts` ke direktori root proyek:

```typescript
@@filename(drizzle.config)
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/database/schema.ts',
  out: './drizzle',
  dbCredentials: {
    url: process.env.DATABASE_URL!,
  },
});
```

Buat migrasi pertama dari schema, lalu terapkan (lihat [Migrasi](/data/drizzle#migrasi)):

```bash
$ npx drizzle-kit generate --name=init
$ npx drizzle-kit migrate
```

#### Definisikan schema dalam TypeScript

Dalam pendekatan code first, Nest menghasilkan schema GraphQL dari class dan decorator-nya (lihat [Tipe objek](/graphql/resolvers#object-types)). Sebuah user:

```typescript
@@filename(src/users/user.model)
import { Field, ID, ObjectType } from '@nestjs/graphql';

@ObjectType()
export class User {
  @Field(() => ID)
  id: string;

  @Field()
  name: string;

  // Not a @Field: UsersResolver adds it to the schema, for the user themselves only.
  email: string;

  @Field()
  createdAt: Date;
}
```

`email` adalah property, tetapi bukan field: hanya field resolver yang memeriksa siapa yang meminta yang [memasukkannya ke dalam schema](/tutorials/graphql-api#batch-field-bersarang-dengan-dataloader). Sebuah post, dan connection yang membungkus daftar post, bentuk yang digunakan Relay dan sebagian besar klien untuk pagination:

```typescript
@@filename(src/posts/post.model)
import { Field, ID, ObjectType } from '@nestjs/graphql';

@ObjectType()
export class Post {
  @Field(() => ID)
  id: string;

  @Field()
  title: string;

  @Field()
  body: string;

  @Field(() => Date, { nullable: true, description: 'Null while the post is a draft.' })
  publishedAt: Date | null;

  @Field()
  createdAt: Date;

  @Field()
  updatedAt: Date;

  // Resolved by PostsResolver as `author`.
  authorId: string;
}

@ObjectType()
export class PostEdge {
  @Field()
  cursor: string;

  @Field(() => Post)
  node: Post;
}

@ObjectType()
export class PageInfo {
  @Field()
  hasNextPage: boolean;

  @Field(() => String, { nullable: true })
  endCursor: string | null;
}

@ObjectType()
export class PostConnection {
  @Field(() => [PostEdge])
  edges: PostEdge[];

  @Field(() => PageInfo)
  pageInfo: PageInfo;
}
```

Sebuah komentar:

```typescript
@@filename(src/posts/comment.model)
import { Field, ID, ObjectType } from '@nestjs/graphql';

@ObjectType()
export class Comment {
  @Field(() => ID)
  id: string;

  @Field()
  body: string;

  @Field()
  createdAt: Date;

  postId: string;
  // Resolved by CommentsResolver as `author`.
  authorId: string;
}
```

Author dan komentar sebuah post bukanlah property dari class-class ini: keduanya adalah field dengan resolver sendiri, yang memuatnya secara batch.

##### Validasi argumen dengan class-validator

Argumen-argumennya adalah class `@ArgsType()` dan `@InputType()` dengan aturan class-validator, yang diperiksa oleh `ValidationPipe` global sebelum resolver berjalan (lihat [Validasi](/application/validation)). Satu class mendefinisikan tipe GraphQL sekaligus aturannya, sehingga keduanya tidak bisa saling menyimpang. GraphQL menolak nilai dengan tipe yang salah; aturan-aturan tersebut memeriksa sisanya, seperti format UUID atau panjang judul:

```typescript
@@filename(src/posts/posts.inputs)
import { ArgsType, Field, ID, InputType, Int } from '@nestjs/graphql';
import { IsOptional, IsString, IsUUID, Length, Max, MaxLength, Min, ValidateIf } from 'class-validator';

// Optional, but never null: @IsOptional() would let a null through to a NOT NULL column.
const ifSent = ValidateIf((_object, value) => value !== undefined);

@ArgsType()
export class PostArgs {
  @Field(() => ID)
  @IsUUID()
  id: string;
}

/** The size of a list, such as a post's comments. */
@ArgsType()
export class FirstArgs {
  @Field(() => Int, { defaultValue: 10 })
  @Min(1)
  @Max(50)
  first: number;
}

@ArgsType()
export class PostsArgs extends FirstArgs {
  @Field(() => String, { nullable: true, description: 'The endCursor of the previous page.' })
  @IsOptional()
  @MaxLength(100)
  after?: string | null;
}

@InputType()
export class CreatePostInput {
  @Field()
  @Length(1, 200)
  title: string;

  @Field()
  @MaxLength(50_000)
  body: string;
}

@InputType()
export class UpdatePostInput {
  @Field(() => ID)
  @IsUUID()
  id: string;

  @Field(() => String, { nullable: true })
  @ifSent
  @IsString()
  @Length(1, 200)
  title?: string;

  @Field(() => String, { nullable: true })
  @ifSent
  @IsString()
  @MaxLength(50_000)
  body?: string;
}

@InputType()
export class AddCommentInput {
  @Field(() => ID)
  @IsUUID()
  postId: string;

  @Field()
  @Length(1, 5_000)
  body: string;
}

@ArgsType()
export class CommentAddedArgs {
  @Field(() => ID)
  @IsUUID()
  postId: string;
}
```

- **Opsional, tidak pernah null.** Klien dapat mengirim `null` untuk argumen apa pun yang nullable. `@IsOptional()` juga melewati aturan untuk `null`, sehingga `title: null` akan mencapai kolom `NOT NULL` dan gagal di sana sebagai error internal. `ifSent` hanya melewatinya ketika field tersebut tidak ada.
- **Setiap daftar memiliki batas maksimum**, dan id harus berupa UUID: PostgreSQL akan menolak string lainnya dengan error-nya sendiri.

#### Baca dan tulis post

Setiap query yang membaca post menambahkan satu kondisi, sehingga apakah draf dapat dilihat diputuskan di satu tempat:

```typescript
@@filename(src/posts/visibility)
import { eq, isNotNull, or, type SQL } from 'drizzle-orm';
import { posts } from '../database/schema.js';

/** The posts a viewer may see: every published post, and their own drafts. Every query that reads posts uses it. */
export function visibleTo(viewerId: string | null): SQL {
  const published = isNotNull(posts.publishedAt);
  return viewerId ? or(published, eq(posts.authorId, viewerId))! : published;
}
```

Driver GraphQL milik Nest mengubah `HttpException` menjadi error dengan kode: 400 menjadi `BAD_REQUEST`, 401 `UNAUTHENTICATED`, 403 `FORBIDDEN`, 422 `BAD_USER_INPUT`, dan setiap status lainnya, termasuk 404 dan 409, menjadi `INTERNAL_SERVER_ERROR`, yang tidak memberi tahu klien apa pun. Jawaban lainnya berupa `GraphQLError` dengan kodenya sendiri:

```typescript
@@filename(src/graphql/errors)
import { Catch, type ValidationError } from '@nestjs/common';
import type { GqlExceptionFilter } from '@nestjs/graphql';
import { GraphQLError } from 'graphql';

export function notFound(what: string): never {
  throw new GraphQLError(`${what} not found`, { extensions: { code: 'NOT_FOUND' } });
}

/** The validation pipe's errors: BAD_USER_INPUT, with every message, by field. */
export function badUserInput(errors: ValidationError[]): GraphQLError {
  const fields = Object.fromEntries(errors.map((error) => [error.property, Object.values(error.constraints ?? {})]));
  return new GraphQLError(Object.values(fields).flat().join('; '), {
    extensions: { code: 'BAD_USER_INPUT', fields },
  });
}

/** A GraphQLError is an answer the code chose: pass it on. Nest would log it as an unexpected error. */
@Catch(GraphQLError)
export class GraphQLErrorFilter implements GqlExceptionFilter {
  catch(error: GraphQLError) {
    return error;
  }
}
```

- **`badUserInput()`** menggantikan exception default `ValidationPipe`, yaitu 400, yang dilaporkan driver sebagai `BAD_REQUEST`, dengan pesan-pesan di dalam `extensions.originalError`.
- **`GraphQLErrorFilter`** adalah [exception filter](/graphql/other-features#exception-filters). Nest mencatat setiap error yang bukan `HttpException` sebagai tidak terduga beserta stack trace-nya: tanpa filter tersebut, setiap `NOT_FOUND` akan dianggap demikian.

Service ini membaca dan menulis post serta komentar:

```typescript
@@filename(src/posts/posts.service)
import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { isUUID } from 'class-validator';
import { and, desc, eq, isNotNull, lt, or, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { GraphQLError } from 'graphql';
import { PubSub } from 'graphql-subscriptions';
import { comments, posts, type CommentRow, type PostRow } from '../database/schema.js';
import { notFound } from '../graphql/errors.js';
import type { AddCommentInput, CreatePostInput, PostsArgs, UpdatePostInput } from './posts.inputs.js';
import { visibleTo } from './visibility.js';

export const PUB_SUB = Symbol('PUB_SUB');
// One topic per post: a comment wakes the subscribers of its own post only.
export const commentAddedTopic = (postId: string) => `commentAdded.${postId}`;

@Injectable()
export class PostsService {
  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    @Inject(PUB_SUB) private readonly pubSub: PubSub,
  ) {}

  /** Published posts, newest first, one page at a time. */
  async list({ first, after }: PostsArgs) {
    const cursor = after ? decodeCursor(after) : undefined;
    const rows = await this.db
      .select()
      .from(posts)
      .where(
        and(
          isNotNull(posts.publishedAt),
          // After the cursor: published earlier, or in the same millisecond with a smaller id.
          cursor &&
            or(
              lt(posts.publishedAt, cursor.publishedAt),
              and(eq(posts.publishedAt, cursor.publishedAt), lt(posts.id, cursor.id)),
            ),
        ),
      )
      .orderBy(desc(posts.publishedAt), desc(posts.id))
      // One more than a page: if it comes back, there's a next page.
      .limit(first + 1);
    const edges = rows.slice(0, first).map((node) => ({ node, cursor: encodeCursor(node) }));
    return { edges, pageInfo: { hasNextPage: rows.length > first, endCursor: edges.at(-1)?.cursor ?? null } };
  }

  /** The post, if the viewer may see it: someone else's draft is as missing as an unknown id. */
  async findVisible(id: string, viewerId: string | null): Promise<PostRow | null> {
    const [post] = await this.db
      .select()
      .from(posts)
      .where(and(eq(posts.id, id), visibleTo(viewerId)));
    return post ?? null;
  }

  async create(authorId: string, input: CreatePostInput): Promise<PostRow> {
    const [post] = await this.db
      .insert(posts)
      .values({ ...input, authorId })
      .returning();
    return post;
  }

  async update(authorId: string, { id, ...changes }: UpdatePostInput): Promise<PostRow> {
    // The author is part of the statement: no window between a check and the write.
    const [post] = await this.db
      .update(posts)
      .set({ ...changes, updatedAt: new Date() })
      .where(and(eq(posts.id, id), eq(posts.authorId, authorId)))
      .returning();
    return post ?? this.refuse(id, authorId);
  }

  async publish(authorId: string, id: string): Promise<PostRow> {
    // coalesce(): publishing a published post again keeps its date.
    const [post] = await this.db
      .update(posts)
      .set({ publishedAt: sql`coalesce(${posts.publishedAt}, now())` })
      .where(and(eq(posts.id, id), eq(posts.authorId, authorId)))
      .returning();
    return post ?? this.refuse(id, authorId);
  }

  async addComment(authorId: string, { postId, body }: AddCommentInput): Promise<CommentRow> {
    // Published posts only: to anyone, the author included, a draft takes no comments.
    if (!(await this.findVisible(postId, null))) {
      notFound('Post');
    }
    const [comment] = await this.db.insert(comments).values({ postId, authorId, body }).returning();
    await this.pubSub.publish(commentAddedTopic(postId), { commentAdded: comment });
    return comment;
  }

  /** Why a write matched nothing: someone else's post is FORBIDDEN, if the user may see it. */
  private async refuse(id: string, userId: string): Promise<never> {
    if (await this.findVisible(id, userId)) {
      throw new ForbiddenException('Only the author can change this post');
    }
    notFound('Post');
  }
}

// The cursor is the last post's publication time and id: opaque to clients,
// but client input all the same, checked before it reaches a query.
function encodeCursor(post: PostRow): string {
  return Buffer.from(`${post.publishedAt!.getTime()}:${post.id}`).toString('base64url');
}

function decodeCursor(cursor: string): { publishedAt: Date; id: string } {
  const [, time, id] = /^(\d{1,15}):([0-9a-f-]{36})$/.exec(Buffer.from(cursor, 'base64url').toString()) ?? [];
  if (!time || !isUUID(id)) {
    throw new GraphQLError('Invalid cursor', { extensions: { code: 'BAD_USER_INPUT' } });
  }
  return { publishedAt: new Date(Number(time)), id };
}
```

- **Daftar melakukan pagination dengan cursor**: waktu publikasi dan id post terakhir, dengan id sebagai penentu urutan (tiebreaker) pada pengurutan, indeks, dan kondisi. Berbeda dengan offset, cursor tidak bergeser ketika sebuah post dipublikasikan saat seseorang sedang membaca halaman 1. Namun, cursor tetap merupakan input klien, sehingga diperiksa sebelum mencapai query.
- **Penulisan berupa satu pernyataan, dengan author di dalam klausa `WHERE`.** Jika tidak ada yang cocok, `refuse()` mencari tahu penyebabnya: post yang boleh dilihat pengguna, tetapi milik orang lain, adalah `FORBIDDEN`. Selain itu, termasuk draf pengguna lain, adalah `NOT_FOUND`, sama seperti id yang tidak ada.

Resolver memetakan query, mutation, dan field milik `Post` ke service (lihat [Resolver](/graphql/resolvers) dan [Mutation](/graphql/mutations)):

```typescript
@@filename(src/posts/posts.resolver)
import { Authenticate, CurrentUser } from '@nestjs/authentication';
import { Args, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { User } from '../users/user.model.js';
import { UsersLoader } from '../users/users.loader.js';
import { CommentsLoader } from './comments.loader.js';
import { Comment } from './comment.model.js';
import { Post, PostConnection } from './post.model.js';
import { CreatePostInput, FirstArgs, PostArgs, PostsArgs, UpdatePostInput } from './posts.inputs.js';
import { PostsService } from './posts.service.js';

// Anyone may read; a signed-in viewer also sees their own drafts.
@Authenticate({ optional: true })
@Resolver(() => Post)
export class PostsResolver {
  constructor(
    private readonly postsService: PostsService,
    private readonly usersLoader: UsersLoader,
    private readonly commentsLoader: CommentsLoader,
  ) {}

  @Query(() => PostConnection)
  posts(@Args() args: PostsArgs) {
    return this.postsService.list(args);
  }

  @Query(() => Post, { nullable: true })
  post(@Args() { id }: PostArgs, @CurrentUser('id') viewerId: string | null) {
    return this.postsService.findVisible(id, viewerId ?? null);
  }

  @ResolveField(() => User)
  author(@Parent() post: Post) {
    return this.usersLoader.load(post.authorId);
  }

  @ResolveField(() => [Comment])
  comments(@Parent() post: Post, @Args() { first }: FirstArgs) {
    return this.commentsLoader.load(post.id, first);
  }

  @Authenticate({ optional: false })
  @Mutation(() => Post)
  createPost(@CurrentUser('id') userId: string, @Args('input') input: CreatePostInput) {
    return this.postsService.create(userId, input);
  }

  @Authenticate({ optional: false })
  @Mutation(() => Post)
  updatePost(@CurrentUser('id') userId: string, @Args('input') input: UpdatePostInput) {
    return this.postsService.update(userId, input);
  }

  @Authenticate({ optional: false })
  @Mutation(() => Post)
  publishPost(@CurrentUser('id') userId: string, @Args() { id }: PostArgs) {
    return this.postsService.publish(userId, id);
  }
}
```

- **Pembacaan terbuka untuk semua orang.** Guard global milik `@nestjs/authentication` mengharuskan adanya user pada setiap operasi, kecuali dinyatakan sebaliknya. Dengan `optional`, pembaca anonim dapat lewat, dan `@CurrentUser()` tetap mendapatkan user ketika request memiliki token yang valid, sehingga author dapat melihat draf mereka. Operasi `@Public()` tidak menjalankan autentikasi, dan `@CurrentUser()` selalu bernilai `null` di sana.
- **Mutation kembali mengharuskan adanya user**, dengan `optional` disetel ke `false`: opsi method digabungkan di atas opsi class.
- **`author` dan `comments` melalui `UsersLoader` dan `CommentsLoader`**, yang akan ditulis pada bagian berikutnya.

#### Batch field bersarang dengan DataLoader

Sebuah query untuk 50 post beserta author-nya menjalankan resolver `author` sebanyak 50 kali, dan jika masing-masing mengirim query sendiri, request tersebut akan mengirim 51 query: masalah N+1. [DataLoader](https://github.com/graphql/dataloader), sebuah library kecil dari proyek GraphQL yang tidak dibahas lebih lanjut di dokumentasi ini, mengumpulkan kunci yang diminta resolver dalam satu tick, lalu memuatnya dengan satu pemanggilan fungsi batch. Setiap tabel memiliki loader-nya sendiri di folder fiturnya: field baru menambahkan method ke loader dari tabel yang dibacanya, bukan ke class bersama. User berdasarkan id:

```typescript
@@filename(src/users/users.loader)
import { Injectable, Scope } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import DataLoader from 'dataloader';
import { getColumns, inArray } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { users } from '../database/schema.js';
import type { User } from './user.model.js';

const { passwordHash: _, ...columns } = getColumns(users);

/** Users by id, for one request. */
@Injectable({ scope: Scope.REQUEST })
export class UsersLoader {
  // Batching without a cache: a subscription is one request for as long as it runs,
  // and each of its events must see the rows as they are now.
  private readonly byId = new DataLoader<string, User | undefined>(
    async (ids) => {
      const rows = await this.db.select(columns).from(users).where(inArray(users.id, [...ids]));
      return ids.map((id) => rows.find((row) => row.id === id));
    },
    { cache: false },
  );

  constructor(@InjectDrizzle() private readonly db: NodePgDatabase) {}

  load(id: string): Promise<User | undefined> {
    return this.byId.load(id);
  }
}
```

- **Request-scoped.** Nest membuat instance baru untuk setiap request (lihat [Cakupan injeksi](/fundamentals/injection-scopes)), sehingga batch satu request tidak pernah tercampur dengan viewer lain, dan tidak ada data yang dimuatnya yang bertahan lebih lama dari request tersebut. Scope ini merambat ke atas: resolver yang meng-inject loader juga bersifat request-scoped. Dalam GraphQL, satu request adalah satu operasi, dan satu subscription adalah satu request selama ia berjalan, apa pun lagi yang dibawa oleh socket-nya.
- **Tanpa cache.** Jika cache DataLoader aktif, event-event berikutnya dari subscription akan diberi baris yang dimuat oleh event pertamanya: komentar yang masuk setelah author-nya memublikasikan post akan tetap menampilkan daftar post author tersebut seperti sebelumnya.

Komentar pertama dari setiap post: `row_number()` menomori komentar setiap post secara terpisah, sedangkan `LIMIT` akan menghitung semuanya sekaligus, dan setiap `first` mendapatkan DataLoader sendiri karena mengubah query:

```typescript
@@filename(src/posts/comments.loader)
import { Injectable, Scope } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import DataLoader from 'dataloader';
import { getColumns, inArray, lte, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { comments, type CommentRow } from '../database/schema.js';

/** The first comments of each post, oldest first, for one request. */
@Injectable({ scope: Scope.REQUEST })
export class CommentsLoader {
  // One DataLoader per `first`.
  private readonly byFirst = new Map<number, DataLoader<string, CommentRow[]>>();

  constructor(@InjectDrizzle() private readonly db: NodePgDatabase) {}

  load(postId: string, first: number): Promise<CommentRow[]> {
    let loader = this.byFirst.get(first);
    if (!loader) {
      // No cache, as in UsersLoader.
      loader = new DataLoader((postIds) => this.firstOfEach([...postIds], first), { cache: false });
      this.byFirst.set(first, loader);
    }
    return loader.load(postId);
  }

  private async firstOfEach(postIds: string[], first: number): Promise<CommentRow[][]> {
    const ranked = this.db
      .select({
        ...getColumns(comments),
        rank: sql<number>`row_number() over (partition by ${comments.postId} order by ${comments.createdAt}, ${comments.id})`.as('rank'),
      })
      .from(comments)
      .where(inArray(comments.postId, postIds))
      .as('ranked');
    const rows = await this.db.select().from(ranked).where(lte(ranked.rank, first)).orderBy(ranked.rank);
    return postIds.map((id) => rows.filter((row) => row.postId === id));
  }
}
```

Post terbaru dari setiap author yang boleh dilihat oleh viewer. Satu request memiliki satu viewer, sehingga kuncinya tidak menyertakannya; sebuah singleton akan terus menyimpan viewer pertama yang dilihatnya:

```typescript
@@filename(src/posts/posts.loader)
import { Injectable, Scope } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import DataLoader from 'dataloader';
import { and, getColumns, inArray, lte, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { posts, type PostRow } from '../database/schema.js';
import { visibleTo } from './visibility.js';

/** The latest posts of each author that the viewer may see, for one request. */
@Injectable({ scope: Scope.REQUEST })
export class PostsLoader {
  // One DataLoader per `first`; a request has one viewer.
  private readonly byFirst = new Map<number, DataLoader<string, PostRow[]>>();

  constructor(@InjectDrizzle() private readonly db: NodePgDatabase) {}

  load(authorId: string, first: number, viewerId: string | null): Promise<PostRow[]> {
    let loader = this.byFirst.get(first);
    if (!loader) {
      // No cache, as in UsersLoader.
      loader = new DataLoader((authorIds) => this.latestOfEach([...authorIds], first, viewerId), { cache: false });
      this.byFirst.set(first, loader);
    }
    return loader.load(authorId);
  }

  private async latestOfEach(authorIds: string[], first: number, viewerId: string | null): Promise<PostRow[][]> {
    const ranked = this.db
      .select({
        ...getColumns(posts),
        rank: sql<number>`row_number() over (partition by ${posts.authorId} order by ${posts.publishedAt} desc nulls first, ${posts.id} desc)`.as('rank'),
      })
      .from(posts)
      .where(and(inArray(posts.authorId, authorIds), visibleTo(viewerId)))
      .as('ranked');
    const rows = await this.db.select().from(ranked).where(lte(ranked.rank, first)).orderBy(ranked.rank);
    return authorIds.map((id) => rows.filter((row) => row.authorId === id));
  }
}
```

`User.posts` membaca post, sehingga resolver-nya berada di folder posts: `PostsModule` mengimpor `UsersModule` untuk `UsersLoader`, dan tidak pernah sebaliknya, agar module-module tersebut tidak saling mengimpor:

```typescript
@@filename(src/posts/user-posts.resolver)
import { Authenticate, CurrentUser } from '@nestjs/authentication';
import { Args, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { User } from '../users/user.model.js';
import { Post } from './post.model.js';
import { FirstArgs } from './posts.inputs.js';
import { PostsLoader } from './posts.loader.js';

// A field of User, resolved here, in the posts feature: PostsModule imports UsersModule, never the reverse.
@Authenticate({ optional: true })
@Resolver(() => User)
export class UserPostsResolver {
  constructor(private readonly postsLoader: PostsLoader) {}

  @ResolveField(() => [Post])
  posts(@Parent() user: User, @Args() { first }: FirstArgs, @CurrentUser('id') viewerId: string | null) {
    return this.postsLoader.load(user.id, first, viewerId ?? null);
  }
}
```

Resolver user memiliki `me` dan `email`:

```typescript
@@filename(src/users/users.resolver)
import { Authenticate, CurrentUser } from '@nestjs/authentication';
import { Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { User } from './user.model.js';

@Authenticate({ optional: true })
@Resolver(() => User)
export class UsersResolver {
  @Authenticate({ optional: false })
  @Query(() => User)
  me(@CurrentUser() user: User) {
    return user;
  }

  // Only the user themselves sees their address; anyone else gets null.
  @ResolveField(() => String, { nullable: true })
  email(@Parent() user: User, @CurrentUser('id') viewerId: string | null) {
    return user.id === viewerId ? user.email : null;
  }
}
```

`email` adalah field resolver, bukan [field middleware](/graphql/field-middleware): middleware hanya memiliki context, yang `req.user`-nya melalui `graphql-ws` adalah milik operasi terakhir yang terautentikasi pada socket tersebut (lihat [GraphQL dan WebSocket](/security/authentication#graphql-dan-websockets)), sedangkan `@CurrentUser()` adalah milik operasi ini.

#### Masuk menggunakan mutation

Pendaftaran, masuk, dan refresh bekerja seperti di [tutorial 1](/tutorials/rest-api-jwt-authentication#proses-masuk-pengguna-dengan-jwt): access token yang berlaku 15 menit, dan refresh token yang berotasi setiap kali digunakan. Di sini semuanya berupa mutation, dan ada tiga berkas yang berbeda dari tutorial 1: user memiliki nama, tipe user adalah model GraphQL, dan realm-nya adalah milik blog tersebut. Users repository adalah satu-satunya kode yang melihat hash kata sandi:

```typescript
@@filename(src/users/users.repository)
import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { users } from '../database/schema.js';
import type { User } from './user.model.js';

const columns = { id: users.id, email: users.email, name: users.name, createdAt: users.createdAt };

/** Only `User` objects leave this class: password hashes stay inside. */
@Injectable()
export class UsersRepository {
  constructor(@InjectDrizzle() private readonly db: NodePgDatabase) {}

  /** The new user, or `null` when the email is taken. */
  async create(email: string, name: string, passwordHash: string): Promise<User | null> {
    // One statement: two sign-ups with the same email can't both succeed.
    const [user] = await this.db
      .insert(users)
      .values({ email: normalize(email), name, passwordHash })
      .onConflictDoNothing({ target: users.email })
      .returning(columns);
    return user ?? null;
  }

  async findById(id: string): Promise<User | null> {
    const [user] = await this.db.select(columns).from(users).where(eq(users.id, id));
    return user ?? null;
  }

  /** For password sign-in only. */
  async findCredentials(email: string): Promise<{ user: User; passwordHash: string } | null> {
    const [row] = await this.db.select().from(users).where(eq(users.email, normalize(email)));
    if (!row) {
      return null;
    }
    const { passwordHash, ...user } = row;
    return { user, passwordHash };
  }
}

export const normalize = (email: string) => email.trim().normalize('NFC').toLowerCase();
```

Users module menyediakannya ke kode autentikasi, dan `UsersLoader` ke fitur posts:

```typescript
@@filename(src/users/users.module)
import { Module } from '@nestjs/common';
import { UsersLoader } from './users.loader.js';
import { UsersRepository } from './users.repository.js';
import { UsersResolver } from './users.resolver.js';

@Module({
  providers: [UsersRepository, UsersLoader, UsersResolver],
  exports: [UsersRepository, UsersLoader],
})
export class UsersModule {}
```

`PasswordHasher` melakukan hash kata sandi dengan scrypt. `verify()` memeriksa hash tiruan ketika akun tidak ditemukan, sehingga waktu response tidak mengungkapkan email mana yang terdaftar:

```typescript
@@filename(src/auth/credentials.service)
import { Injectable } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import { GraphQLError } from 'graphql';
import type { User } from '../users/user.model.js';
import { UsersRepository } from '../users/users.repository.js';

@Injectable()
export class CredentialsService {
  constructor(
    private readonly usersRepository: UsersRepository,
    private readonly passwordHasher: PasswordHasher,
  ) {}

  async register(email: string, name: string, password: string): Promise<User> {
    const user = await this.usersRepository.create(email, name, await this.passwordHasher.hash(password));
    if (!user) {
      throw new GraphQLError('Email already registered', { extensions: { code: 'EMAIL_TAKEN' } });
    }
    return user;
  }

  /** The user, or `null` when the email or the password is wrong. */
  async verify(email: string, password: string): Promise<User | null> {
    const found = await this.usersRepository.findCredentials(email);
    // With no account, verify() checks a dummy hash, so the response
    // time doesn't reveal which emails are registered.
    const valid = await this.passwordHasher.verify(password, found?.passwordHash);
    return valid && found ? found.user : null;
  }
}
```

`JwtBearerProvider` membaca header `Authorization`, memeriksa tanda tangan, kedaluwarsa, issuer, dan audience token, lalu meneruskan klaimnya ke `validate()`:

```typescript
@@filename(src/auth/jwt-auth.provider)
import { Injectable } from '@nestjs/common';
import { AuthenticationRegistry, JwtBearerProvider, type JwtClaims } from '@nestjs/authentication';
import type { User } from '../users/user.model.js';
import { UsersRepository } from '../users/users.repository.js';

@Injectable()
export class JwtAuth extends JwtBearerProvider<User> {
  constructor(
    private readonly usersRepository: UsersRepository,
    registry: AuthenticationRegistry,
  ) {
    // The key, issuer and audience come from the `accessToken` options.
    super({ realm: 'blog' });
    registry.registerProvider(this);
  }

  // Called once the signature, `exp`, `iss` and `aud` checked out.
  // Returning null (the user was deleted) rejects the token.
  validate({ sub }: JwtClaims) {
    return sub ? this.usersRepository.findById(sub) : null;
  }
}
```

Dua berkas lainnya diambil dari tutorial 1. Salin `src/auth/drizzle-refresh-token.store.ts` dari [Simpan refresh token](/tutorials/rest-api-jwt-authentication#menyimpan-refresh-token) apa adanya: berkas ini menyimpan refresh token di PostgreSQL, dan `UPDATE` kondisionalnya memastikan tepat satu dari dua refresh dengan token yang sama yang berhasil. Salin `src/auth/auth-types.ts` dari [User](/tutorials/rest-api-jwt-authentication#pengguna), dengan `User` diimpor dari `../users/user.model.js` alih-alih `../users/user.js`, sehingga `@CurrentUser('id')` hanya menerima kunci dari `User`.

Input dari mutation-mutation tersebut, dan apa yang dikembalikannya:

```typescript
@@filename(src/auth/auth.inputs)
import { Field, InputType, Int, ObjectType } from '@nestjs/graphql';
import { IsEmail, IsNotEmpty, Length, MaxLength } from 'class-validator';

@InputType()
export class SignUpInput {
  @Field()
  @IsEmail()
  email: string;

  @Field()
  @Length(1, 100)
  name: string;

  @Field()
  @Length(12, 128)
  password: string;
}

@InputType()
export class SignInInput {
  @Field()
  @IsEmail()
  email: string;

  // No minimum here: a password set under an older rule still signs in.
  @Field()
  @MaxLength(128)
  password: string;
}

@InputType()
export class RefreshTokenInput {
  @Field()
  @IsNotEmpty()
  refreshToken: string;
}

@ObjectType()
export class AuthPayload {
  @Field()
  accessToken: string;

  @Field()
  refreshToken: string;

  @Field(() => Int, { description: "The access token's lifetime, in seconds." })
  expiresIn: number;
}
```

Resolver menerbitkan token dengan `TokenService`. Refresh token yang digunakan ulang berarti ada dua pihak yang memegangnya, sehingga `TokenService` mencabut seluruh keluarganya dan melempar `AuthenticationError`, yang diterima klien sebagai `UNAUTHENTICATED` (lihat [Terbitkan token untuk aplikasi seluler](/security/authentication#menerbitkan-token-ke-aplikasi-mobile)):

```typescript
@@filename(src/auth/auth.resolver)
import { Logger, UnauthorizedException, UseGuards } from '@nestjs/common';
import { Public, TokenService } from '@nestjs/authentication';
import { Args, Mutation, Resolver } from '@nestjs/graphql';
import { SkipThrottle, Throttle, hours, minutes } from '@nestjs/throttler';
import { AuthPayload, RefreshTokenInput, SignInInput, SignUpInput } from './auth.inputs.js';
import { CredentialsService } from './credentials.service.js';
import { GqlThrottlerGuard } from './gql-throttler.guard.js';

@Public()
@UseGuards(GqlThrottlerGuard)
@Resolver()
export class AuthResolver {
  private readonly logger = new Logger(AuthResolver.name);

  constructor(
    private readonly credentialsService: CredentialsService,
    private readonly tokenService: TokenService,
  ) {}

  @SkipThrottle({ account: true })
  @Throttle({ default: { limit: 10, ttl: hours(1) } })
  @Mutation(() => AuthPayload)
  async signUp(@Args('input') { email, name, password }: SignUpInput) {
    const user = await this.credentialsService.register(email, name, password);
    return this.tokenService.issue(user.id, { method: 'password', claims: { amr: ['pwd'] } });
  }

  @Throttle({
    default: { limit: 30, ttl: minutes(15) },
    account: { limit: 5, ttl: minutes(15) },
  })
  @Mutation(() => AuthPayload)
  async signIn(@Args('input') { email, password }: SignInInput) {
    const user = await this.credentialsService.verify(email, password);
    if (!user) {
      this.logger.warn('Sign-in failed', { email });
      throw new UnauthorizedException('Invalid email or password');
    }
    return this.tokenService.issue(user.id, { method: 'password', claims: { amr: ['pwd'] } });
  }

  // An unknown, expired or reused refresh token is UNAUTHENTICATED; reuse revokes the family.
  @Mutation(() => AuthPayload)
  refreshToken(@Args('input') { refreshToken }: RefreshTokenInput) {
    return this.tokenService.refresh(refreshToken);
  }
}
```

Auth module:

```typescript
@@filename(src/auth/auth.module)
import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module.js';
import { AuthResolver } from './auth.resolver.js';
import { CredentialsService } from './credentials.service.js';
import { DrizzleRefreshTokenStore } from './drizzle-refresh-token.store.js';
import { JwtAuth } from './jwt-auth.provider.js';

@Module({
  imports: [UsersModule],
  providers: [AuthResolver, JwtAuth, CredentialsService, DrizzleRefreshTokenStore],
})
export class AuthModule {}
```

##### Batasi laju proses masuk (rate-limit sign-in)

Batasannya sama dengan [tutorial 1](/tutorials/rest-api-jwt-authentication#membatasi-laju-proses-masuk). `GqlThrottlerGuard`, di `src/auth/gql-throttler.guard.ts`, adalah guard dari [GraphQL](/security/rate-limiting#graphql), yang diterapkan hanya pada `AuthResolver`, karena dengan `fieldResolverEnhancers` sebuah guard global akan menghitung setiap field yang di-resolve. Guard ini juga meng-override `throwThrottlingException()` untuk melempar `GraphQLError` dengan kode `TOO_MANY_REQUESTS` dan `retryAfter`, yaitu jumlah detik hingga pemblokiran berakhir (`timeToBlockExpire`): kode 429 akan sampai ke klien sebagai `INTERNAL_SERVER_ERROR`. Yang spesifik untuk aplikasi ini adalah tracker `account`, yang dikonfigurasi oleh `AppModule`, dan yang membaca email dari argumen mutation alih-alih request body, dinormalisasi dengan `normalize()` milik repository users. File yang sama mengekspornya:

```typescript
@@filename(src/auth/gql-throttler.guard)
// ...

/** The address the mutation's `input` names, normalized as the users table stores it, or `''`. */
export function accountEmail(context: ExecutionContext): string {
  const email = GqlExecutionContext.create(context).getArgs<{ input?: { email?: unknown } }>().input?.email;
  return typeof email === 'string' ? normalize(email) : '';
}
```

#### Konfigurasi module GraphQL

Opsi module GraphQL berasal dari sebuah class, yang dibuat oleh Nest beserta dependensinya (lihat [Konfigurasi async](/graphql/quick-start#konfigurasi-async)):

```typescript
@@filename(src/graphql/graphql.config)
import type { IncomingMessage } from 'node:http';
import type { ApolloDriverConfig } from '@nestjs/apollo';
import { Injectable } from '@nestjs/common';
import { WsAuthenticator } from '@nestjs/authentication';
import type { GqlOptionsFactory } from '@nestjs/graphql';
import { GraphQLError, getOperationAST, parse } from 'graphql';
import type { Context, SubscribePayload } from 'graphql-ws';
import type { Extra } from 'graphql-ws/use/ws';

type SocketContext = Context<Record<string, unknown> | undefined, Extra>;

@Injectable()
export class GraphqlConfig implements GqlOptionsFactory<ApolloDriverConfig> {
  constructor(private readonly wsAuthenticator: WsAuthenticator) {}

  createGqlOptions(): ApolloDriverConfig {
    const production = process.env.NODE_ENV === 'production';
    return {
      autoSchemaFile: true,
      sortSchema: true,
      subscriptions: {
        'graphql-ws': {
          onConnect: (context) => this.authenticateSocket(context as SocketContext),
          onSubscribe: (_context, _id, payload) => this.checkSocketOperation(payload),
        },
      },
      // Called for every operation. Over graphql-ws, the socket's upgrade request stands in for `req`.
      context: ({ req, res, extra }: { req?: IncomingMessage; res?: unknown; extra?: Extra }) => ({
        req: req ?? extra?.request,
        res,
      }),
      fieldResolverEnhancers: ['guards', 'interceptors', 'filters'],
      formatError: (error) =>
        // In production, an error nobody threw on purpose tells the client nothing.
        production && error.extensions?.code === 'INTERNAL_SERVER_ERROR'
          ? { message: 'Internal server error', path: error.path, extensions: { code: 'INTERNAL_SERVER_ERROR' } }
          : error,
    };
  }

  /** Runs once per socket: `false` closes it with 4403 Forbidden. */
  private async authenticateSocket({ connectionParams, extra }: SocketContext) {
    // Browsers can't set headers on a WebSocket: the token comes in connectionParams,
    // and goes on the upgrade request, where the guard reads it for every operation.
    if (typeof connectionParams?.authorization === 'string') {
      extra.request.headers.authorization = connectionParams.authorization;
    }
    const result = await this.wsAuthenticator.authenticateConnection(extra.socket, extra.request, { required: false });
    return result !== null;
  }

  /**
   * graphql-ws runs operations outside Apollo Server, whose plugins don't apply to them.
   * The socket serves subscriptions only; queries and mutations go over HTTP.
   */
  private checkSocketOperation({ query, operationName }: SubscribePayload) {
    let document;
    try {
      document = parse(query);
    } catch (error) {
      return [error as GraphQLError];
    }
    if (getOperationAST(document, operationName)?.operation !== 'subscription') {
      return [new GraphQLError('Only subscriptions are served over WebSocket: send queries and mutations over HTTP')];
    }
    return undefined;
  }
}
```

- **`context` adalah sebuah fungsi**, sebagaimana diwajibkan oleh [GraphQL dan WebSockets](/security/authentication#graphql-dan-websockets): guard membaca header dari `req` milik context.
- **`fieldResolverEnhancers`** membuat Nest menjalankan guard, interceptor, dan filter pada field resolver juga (lihat [Jalankan enhancer di tingkat field resolver](/graphql/other-features#execute-enhancers-at-the-field-resolver-level)). Guard memberi mereka `@CurrentUser()`. Filter mencatat log atas apa yang dilempar: tanpa filter, error di `Post.author` akan sampai ke klien tanpa satu baris pun di log.
- **`formatError` menyembunyikan error tak terduga di produksi.** Apollo Server menghilangkan stack trace di sana, tetapi mempertahankan pesannya, seperti error database yang menyebutkan nama host.
- **Socket diautentikasi sekali, saat dibuka.** Browser tidak dapat mengatur header pada WebSocket, sehingga klien mengirim token di `connectionParams`. `authenticateSocket()` menyalinnya ke request upgrade, dan memeriksanya dengan `WsAuthenticator`, yang menjalankan provider milik guard. `false` menutup socket dengan 4403 sebelum operasi apa pun.
- **Socket hanya melayani subscription.** `graphql-ws` mengeksekusi sendiri apa yang diterimanya, di luar Apollo Server, sehingga plugin Apollo Server tidak pernah melihatnya, dan ia menjalankan query maupun mutation sama mudahnya seperti subscription. Driver Apollo menerapkan pengaturan `introspection` ke socket sejak `@nestjs/apollo` 14.2.2; sebelumnya, query introspection mendapatkan schema melalui socket bahkan di produksi. `checkSocketOperation()` menolak semua selain subscription, sehingga satu-satunya cara mengirim query atau mutation adalah melalui HTTP, dengan pemeriksaan Apollo Server.

#### Kirim komentar baru dengan subscription

Dua resolver melayani komentar: satu untuk field `author`, yang menyuntikkan `UsersLoader`, dan satu untuk mutation `addComment` dan subscription `commentAdded` (lihat [Subscriptions](/graphql/subscriptions)). Nest mengharuskan resolver dengan `@Subscription()` menjadi singleton, sehingga tidak dapat menyuntikkan provider dengan scope request:

```typescript
@@filename(src/posts/comments.resolver)
import { Inject } from '@nestjs/common';
import { Authenticate, CurrentUser } from '@nestjs/authentication';
import { Args, Mutation, Parent, ResolveField, Resolver, Subscription } from '@nestjs/graphql';
import { PubSub } from 'graphql-subscriptions';
import { notFound } from '../graphql/errors.js';
import { User } from '../users/user.model.js';
import { UsersLoader } from '../users/users.loader.js';
import { Comment } from './comment.model.js';
import { AddCommentInput, CommentAddedArgs } from './posts.inputs.js';
import { PostsService, PUB_SUB, commentAddedTopic } from './posts.service.js';

// Request-scoped, since it injects UsersLoader.
@Authenticate({ optional: true })
@Resolver(() => Comment)
export class CommentAuthorResolver {
  constructor(private readonly usersLoader: UsersLoader) {}

  @ResolveField(() => User)
  author(@Parent() comment: Comment) {
    return this.usersLoader.load(comment.authorId);
  }
}

// A singleton: Nest requires one for a resolver with a @Subscription().
@Resolver(() => Comment)
export class CommentsResolver {
  constructor(
    private readonly postsService: PostsService,
    @Inject(PUB_SUB) private readonly pubSub: PubSub,
  ) {}

  @Mutation(() => Comment)
  addComment(@CurrentUser('id') userId: string, @Args('input') input: AddCommentInput) {
    return this.postsService.addComment(userId, input);
  }

  @Subscription(() => Comment)
  async commentAdded(@Args() { postId }: CommentAddedArgs, @CurrentUser('id') userId: string) {
    // Subscribing to someone else's draft is the same as to a post that doesn't exist.
    if (!(await this.postsService.findVisible(postId, userId))) {
      notFound('Post');
    }
    // One topic per post: a comment wakes only the subscribers of its own post.
    return this.pubSub.asyncIterableIterator(commentAddedTopic(postId));
  }
}
```

- **Diautentikasi per operasi.** Guard berjalan untuk subscription, dengan token yang digunakan saat socket dibuka.
- **Draf milik orang lain adalah `NOT_FOUND`.** Draf tidak menerima komentar, tetapi jawaban lain apa pun akan memberi tahu klien bahwa draf tersebut ada.
- **Satu topik per post**, alih-alih satu topik dan sebuah [`filter`](/graphql/subscriptions#memfilter-subscription), yang akan berjalan untuk setiap subscriber dari setiap post pada setiap komentar.

Module posts menyediakan keempat resolver, service, kedua loader, dan `PubSub`:

```typescript
@@filename(src/posts/posts.module)
import { Module } from '@nestjs/common';
import { PubSub } from 'graphql-subscriptions';
import { UsersModule } from '../users/users.module.js';
import { CommentAuthorResolver, CommentsResolver } from './comments.resolver.js';
import { CommentsLoader } from './comments.loader.js';
import { PostsLoader } from './posts.loader.js';
import { PostsResolver } from './posts.resolver.js';
import { PostsService, PUB_SUB } from './posts.service.js';
import { UserPostsResolver } from './user-posts.resolver.js';

@Module({
  // For UsersLoader. UsersModule imports nothing of the posts feature.
  imports: [UsersModule],
  providers: [
    PostsResolver,
    CommentsResolver,
    CommentAuthorResolver,
    UserPostsResolver,
    PostsService,
    PostsLoader,
    CommentsLoader,
    // In memory, in this process: see the production checklist.
    { provide: PUB_SUB, useValue: new PubSub() },
  ],
  exports: [PostsLoader, CommentsLoader],
})
export class PostsModule {}
```

#### Rakit aplikasi

Root module mendaftarkan konfigurasi, database, autentikasi, GraphQL, dan batasan laju (rate limit), serta pipe dan filter yang berlaku untuk setiap operasi:

```typescript
@@filename(src/app.module)
import { ApolloDriver, type ApolloDriverConfig } from '@nestjs/apollo';
import { Module, ValidationPipe } from '@nestjs/common';
import { APP_FILTER, APP_PIPE } from '@nestjs/core';
import { AuthenticationModule } from '@nestjs/authentication';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { DrizzleModule } from '@nestjs/drizzle';
import { GraphQLModule } from '@nestjs/graphql';
import { createObserveModule } from '@nestjs/observe';
import { ThrottlerModule, minutes, normalizeIp } from '@nestjs/throttler';
import { drizzle } from 'drizzle-orm/node-postgres';
import { AuthModule } from './auth/auth.module.js';
import { accountEmail } from './auth/gql-throttler.guard.js';
import { envSchema, type Env } from './config.js';
import { badUserInput, GraphQLErrorFilter } from './graphql/errors.js';
import { GraphqlConfig } from './graphql/graphql.config.js';
import { PostsModule } from './posts/posts.module.js';
import { UsersModule } from './users/users.module.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
  imports: [
    // First, so it shuts down last and still sends what the other modules did.
    ObserveModule.forRoot({
      // Empty until `npx @nestjs/observe link` writes the key pair into .env: the SDK then sends nothing.
      appKey: process.env.OBSERVE_APP_KEY ?? '',
      appSecret: process.env.OBSERVE_APP_SECRET ?? '',
      serviceId: 'blog-api',
    }),
    ConfigModule.forRoot({ isGlobal: true, validationSchema: envSchema }),
    DrizzleModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        drizzle,
        connection: config.get('DATABASE_URL', { infer: true }),
      }),
    }),
    AuthenticationModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        accessToken: {
          key: config.get('JWT_SECRET', { infer: true }),
          issuer: 'blog-api',
          audience: 'blog-api',
          ttl: '15m',
        },
        refreshToken: { ttl: '30d', absoluteTtl: '90d' },
      }),
    }),
    GraphQLModule.forRootAsync<ApolloDriverConfig>({
      driver: ApolloDriver,
      useClass: GraphqlConfig,
    }),
    ThrottlerModule.forRoot([
      // Per IP address, on the mutations that sign users in.
      { name: 'default', ttl: minutes(1), limit: 100 },
      // Per email and IP address, wherever the mutation's input names an account.
      {
        name: 'account',
        ttl: minutes(15),
        limit: 5,
        skipIf: (context) => !accountEmail(context),
        getTracker: (req, context) => `${accountEmail(context)}|${normalizeIp(req.ip)}`,
      },
    ]),
    UsersModule,
    AuthModule,
    PostsModule,
  ],
  providers: [
    { provide: APP_PIPE, useValue: new ValidationPipe({ transform: true, exceptionFactory: badUserInput }) },
    { provide: APP_FILTER, useClass: GraphQLErrorFilter },
  ],
})
export class AppModule {}
```

- **`ObserveModule` berada di urutan pertama** dalam `imports`, seperti halnya pada [mulai cepat SDK](/observability/sdk#mulai-cepat): module dimatikan dalam urutan terbalik, sehingga ia berhenti paling akhir, dan mengirimkan apa yang dicatat oleh module lainnya (lihat [Shutdown](/observability/sdk#shutdown)). `createObserveModule()` mengembalikannya bersama `ObserveInstrument`, yang diteruskan `main.ts` ke Nest.
- **Pasangan kunci kosong hingga Anda menautkan proyek.** Tanpa pasangan kunci, SDK tidak mengirim apa pun, dan menyatakannya saat startup. `npx @nestjs/observe link` menulis `OBSERVE_APP_KEY` dan `OBSERVE_APP_SECRET` ke dalam `.env`, dan menambahkan `--env-file .env` ke skrip `start`, sehingga keduanya berada di environment sebelum `AppModule` diimpor, saat SDK membacanya (lihat [Menautkan dari terminal](/observability/sdk#menautkan-dari-terminal)).
- **`transform: true`** membuat argumen menjadi instance dari class-nya, yang dibutuhkan oleh class-validator. Pipe dan filter adalah provider dari `AppModule`, sehingga pengujian juga mendapatkannya.

`main.ts` membuat aplikasi pada Node adapter, dengan opsi, termasuk `instrument`, sebagai argumen ketiga:

```typescript
@@filename(src/main)
import { ConsoleLogger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { NodeAdapter, type NestNodeApplication } from '@nestjs/platform-node';
import { AppModule, ObserveInstrument } from './app.module.js';
import type { Env } from './config.js';

const production = process.env.NODE_ENV === 'production';
const app = await NestFactory.create<NestNodeApplication>(AppModule, new NodeAdapter(), {
  instrument: ObserveInstrument,
  logger: new ConsoleLogger({
    // One JSON object per line in production; readable text in development.
    json: production,
    // Masks these properties wherever they appear in a logged object.
    redact: ['password', 'authorization', 'accessToken', 'refreshToken'],
  }),
});
app.useSecurityHeaders({
  // GraphiQL, served outside production only, loads its scripts from unpkg.com.
  contentSecurityPolicy: production
    ? true
    : { directives: { scriptSrc: ["'self'", "'unsafe-inline'", 'https://unpkg.com'] } },
});
app.enableShutdownHooks();

const config = app.get<ConfigService<Env, true>>(ConfigService);
app.enableCors({ origin: config.get('CORS_ORIGINS', { infer: true }) });

await app.listen(config.get('PORT', { infer: true }));
```

Log berupa JSON di produksi, dengan kata sandi dan token disamarkan (lihat [JSON logging](/application/logger#json-logging)). Kebijakan keamanan dilonggarkan di luar produksi untuk GraphiQL, yang memuat skripnya dari `unpkg.com` (lihat [Swagger UI dan GraphQL IDEs](/security/helmet#swagger-ui-dan-ide-graphql)). CORS hanya mengizinkan `CORS_ORIGINS` (lihat [Origin yang diizinkan secara default](/security/cors#origin-yang-diizinkan-secara-default)).

#### Isi awal (seed) database

Sebuah skrip mengisi blog dengan dua pengguna, dua belas post yang dipublikasikan, masing-masing satu draf, dan komentar:

```typescript
@@filename(src/database/seed)
import { PasswordHasher } from '@nestjs/authentication';
import { drizzle } from 'drizzle-orm/node-postgres';
import { envSchema } from '../config.js';
import { comments, posts, users } from './schema.js';

// Development data: empties the tables, then adds two users, their posts and comments.
const { NODE_ENV, DATABASE_URL } = envSchema.parse(process.env);
if (NODE_ENV === 'production') {
  throw new Error('Refusing to seed a production database');
}
const db = drizzle(DATABASE_URL);
const passwordHash = await new PasswordHasher().hash('correct horse battery');
await db.execute('TRUNCATE users, posts, comments, refresh_tokens');

const [ada, bob] = await db
  .insert(users)
  .values([
    { email: 'ada@example.com', name: 'Ada', passwordHash },
    { email: 'bob@example.com', name: 'Bob', passwordHash },
  ])
  .returning();
// Twelve published posts, an hour apart, by Ada and Bob in turn, and a draft each.
const published = await db
  .insert(posts)
  .values(
    Array.from({ length: 12 }, (_, i) => ({
      authorId: [ada, bob][i % 2].id,
      title: `Post ${i + 1}`,
      body: `The body of post ${i + 1}.`,
      publishedAt: new Date(Date.now() - (12 - i) * 3_600_000),
    })),
  )
  .returning();
await db.insert(posts).values([
  { authorId: ada.id, title: "Ada's draft", body: 'Not ready yet.' },
  { authorId: bob.id, title: "Bob's draft", body: 'Not ready either.' },
]);
// A comment on each post, by the other user.
await db
  .insert(comments)
  .values(published.map((post) => ({ postId: post.id, authorId: post.authorId === ada.id ? bob.id : ada.id, body: `About ${post.title}` })));

console.log(`Seeded 2 users, ${published.length} published posts and 2 drafts`);
await db.$client.end();
```

Tambahkan skrip ke `package.json`:

```json
"db:seed": "node --env-file-if-exists=.env dist/database/seed.js"
```

Build aplikasi, lalu lakukan seed:

```bash
$ npm run build
$ npm run db:seed
...
Seeded 2 users, 12 published posts and 2 drafts
```

#### Coba sekarang

Jalankan aplikasi:

```bash
$ npm run start
```

Di pengembangan, GraphiQL berada di `http://localhost:3000/graphql`, URL milik API itu sendiri: tambahkan header `Authorization` di editor header-nya untuk menjalankan operasi sebagai pengguna. Dengan curl, masuk sebagai Ada dan Bob, dan simpan token akses mereka:

```bash
$ curl localhost:3000/graphql --json '{"query":"mutation ($input: SignInInput!) { signIn(input: $input) { accessToken refreshToken expiresIn } }","variables":{"input":{"email":"ada@example.com","password":"correct horse battery"}}}'
{"data":{"signIn":{"accessToken":"eyJhbGciOiJIUzI1NiIs...","refreshToken":"I-NorWBT--e6Jkit...","expiresIn":900}}}
$ ADA=eyJhbGciOiJIUzI1NiIs...
$ BOB=eyJhbGciOiJIUzI1NiIs... # the same, with bob@example.com
```

Halaman pertama dari post yang dipublikasikan, lalu halaman berikutnya, yang dimulai setelah `endCursor`:

```bash
$ curl localhost:3000/graphql --json '{"query":"{ posts(first: 2) { edges { node { title author { name email } comments(first: 1) { body } } } pageInfo { hasNextPage endCursor } } }"}'
{"data":{"posts":{"edges":[{"node":{"title":"Post 12","author":{"name":"Bob","email":null},"comments":[{"body":"About Post 12"}]}},...],"pageInfo":{"hasNextPage":true,"endCursor":"MTc5NTY3Njg0NzQzMTo3NTYwM2RiNC0xZjJlLTQ1MDYtOTVjNy0wNzM3MmY0NjdiMzc"}}}}
$ curl localhost:3000/graphql --json '{"query":"query ($after: String) { posts(first: 2, after: $after) { edges { node { title } } } }","variables":{"after":"MTc5NTY3Njg0NzQzMTo3NTYwM2RiNC0xZjJlLTQ1MDYtOTVjNy0wNzM3MmY0NjdiMzc"}}'
{"data":{"posts":{"edges":[{"node":{"title":"Post 10"}},{"node":{"title":"Post 9"}}]}}}
```

Daftar milik Ada sendiri dimulai dengan drafnya. Bob mendapatkan `null` untuk draf tersebut, sama seperti untuk id yang tidak ada:

```bash
$ curl localhost:3000/graphql -H "Authorization: Bearer $ADA" --json '{"query":"{ me { posts(first: 2) { id title publishedAt } } }"}'
{"data":{"me":{"posts":[{"id":"5761230b-00cd-4fbd-aedc-7a751770daa9","title":"Ada's draft","publishedAt":null},{"id":"75603db4-1f2e-4506-95c7-07372f467b37","title":"Post 11",...}]}}}
$ curl localhost:3000/graphql -H "Authorization: Bearer $BOB" --json '{"query":"query ($id: ID!) { post(id: $id) { title } }","variables":{"id":"5761230b-00cd-4fbd-aedc-7a751770daa9"}}'
{"data":{"post":null}}
```

Error membawa kode: Bob tidak dapat mengubah post Ada, dan judul tidak boleh `null`. Di pengembangan, `extensions` juga memiliki stack trace:

```bash
$ curl localhost:3000/graphql -H "Authorization: Bearer $BOB" --json '{"query":"mutation ($id: ID!) { updatePost(input: { id: $id, title: \"Mine now\" }) { title } }","variables":{"id":"75603db4-1f2e-4506-95c7-07372f467b37"}}'
{"errors":[{"message":"Only the author can change this post",...,"extensions":{"code":"FORBIDDEN",...}}],"data":null}
$ curl localhost:3000/graphql -H "Authorization: Bearer $ADA" --json '{"query":"mutation ($id: ID!) { updatePost(input: { id: $id, title: null }) { title } }","variables":{"id":"75603db4-1f2e-4506-95c7-07372f467b37"}}'
{"errors":[{"message":"title must be longer than or equal to 1 characters; title must be a string",...,"extensions":{"code":"BAD_USER_INPUT","fields":{"title":[...]},...}}],"data":null}
```

Sebuah skrip singkat memantau komentar dari suatu post, dengan token yang Anda berikan:

```typescript
@@filename(scripts/watch-comments)
// Prints the comments added to a post as they arrive: node scripts/watch-comments.ts <postId> <accessToken>
import { createClient } from 'graphql-ws';

const [postId, accessToken] = process.argv.slice(2);
const client = createClient({
  url: process.env.WS_URL ?? 'ws://localhost:3000/graphql',
  // Sent once, when the socket opens. Node.js 22 has a WebSocket client built in, as browsers do.
  connectionParams: { authorization: `Bearer ${accessToken}` },
  retryAttempts: 0,
});

try {
  const comments = client.iterate({
    query: 'subscription ($postId: ID!) { commentAdded(postId: $postId) { body author { name } } }',
    variables: { postId },
  });
  for await (const result of comments) {
    console.log(JSON.stringify(result));
  }
} catch (error) {
  // The server closed the socket: 4403 when it refused the token.
  const { code, reason } = error as CloseEvent;
  console.error(`Closed: ${code} ${reason}`);
}
```

Jalankan di terminal kedua, dengan id `Post 11` milik Ada dan token milik Bob, lalu tambahkan komentar sebagai Ada di terminal pertama. Skrip akan mencetaknya, dan dengan token yang salah server menutup socket sebelum subscription apa pun:

```bash
$ node scripts/watch-comments.ts 75603db4-1f2e-4506-95c7-07372f467b37 $BOB
{"data":{"commentAdded":{"body":"Thanks for reading!","author":{"name":"Ada"}}}}
$ node scripts/watch-comments.ts 75603db4-1f2e-4506-95c7-07372f467b37 not-a-token
Closed: 4403 Forbidden
```

Komentar, ditambahkan sebagai Ada dari terminal pertama:

```bash
$ curl localhost:3000/graphql -H "Authorization: Bearer $ADA" --json '{"query":"mutation ($input: AddCommentInput!) { addComment(input: $input) { id } }","variables":{"input":{"postId":"75603db4-1f2e-4506-95c7-07372f467b37","body":"Thanks for reading!"}}}'
{"data":{"addComment":{"id":"c7ca2df6-811b-4292-9b9b-067281eab611"}}}
```

#### Uji aplikasi

Pengujian menjalankan `AppModule` yang sebenarnya pada database pengujian PostgreSQL, dengan koneksi yang menghitung pernyataan SQL yang dikirimnya, dan biaya scrypt yang lebih rendah. Sebagian besar mengirim operasi dengan `app.inject()`, yang disediakan oleh Node adapter; pengujian WebSocket mendengarkan pada suatu port:

```typescript
@@filename(test/test-app)
import { fileURLToPath } from 'node:url';
import { PasswordHasher } from '@nestjs/authentication';
import { getDrizzleToken } from '@nestjs/drizzle';
import { NodeAdapter, type NestNodeApplication } from '@nestjs/platform-node';
import { Test } from '@nestjs/testing';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';

export interface TestApp {
  app: NestNodeApplication;
  /** How many SQL statements the application has sent so far. */
  sqlCount: () => number;
  close: () => Promise<void>;
}

/** The real AppModule on the database in TEST_DATABASE_URL, emptied first. */
export async function createTestApp(): Promise<TestApp> {
  // Imported here, so a test file can set NODE_ENV before the module reads it.
  const { AppModule } = await import('../src/app.module.js');
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  let count = 0;
  const db = drizzle({ client: pool, logger: { logQuery: () => void count++ } });
  await migrate(db, { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
  await db.execute(sql`TRUNCATE users, posts, comments, refresh_tokens CASCADE`);

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(getDrizzleToken())
    .useValue(db)
    // scrypt at the default cost takes 128 MiB and a few hundred ms per hash.
    .overrideProvider(PasswordHasher)
    .useValue(new PasswordHasher({ logN: 10 }))
    .compile();
  const app = moduleRef.createNestApplication<NestNodeApplication>(new NodeAdapter());
  await app.init();
  return {
    app,
    sqlCount: () => count,
    close: async () => {
      await app.close();
      await pool.end();
    },
  };
}

export interface GqlResult {
  data?: any;
  errors?: { message: string; path?: string[]; extensions: { code: string; [key: string]: unknown } }[];
}

let clients = 0;

/** Sends an operation with app.inject(), from an address of its own. */
export async function gql(
  app: NestNodeApplication,
  query: string,
  { variables, token }: { variables?: Record<string, unknown>; token?: string } = {},
): Promise<GqlResult> {
  const res = await app.inject({
    method: 'POST',
    url: '/graphql',
    headers: token ? { authorization: `Bearer ${token}` } : {},
    payload: { query, variables },
    // Sign-up is limited per IP address: each test client gets an address of its own.
    remoteAddress: `10.0.0.${++clients}`,
  });
  return res.json();
}

export async function signUp(app: NestNodeApplication, name: string): Promise<{ accessToken: string; refreshToken: string }> {
  const { data } = await gql(app, 'mutation ($input: SignUpInput!) { signUp(input: $input) { accessToken refreshToken } }', {
    variables: { input: { email: `${name.toLowerCase()}@example.com`, name, password: 'correct horse battery' } },
  });
  return data.signUp;
}

/** Creates a post, and publishes it unless it's to stay a draft. */
export async function createPost(app: NestNodeApplication, token: string, title: string, publish = true): Promise<string> {
  const create = 'mutation ($input: CreatePostInput!) { createPost(input: $input) { id } }';
  const { id } = (await gql(app, create, { token, variables: { input: { title, body: '' } } })).data.createPost;
  if (publish) {
    await gql(app, 'mutation ($id: ID!) { publishPost(id: $id) { id } }', { token, variables: { id } });
  }
  return id;
}
```

Konfigurasi pengujian memberikan environment kepada aplikasi, dan menjalankan file secara berurutan, karena mereka berbagi database:

```typescript
@@filename(vitest.config.e2e)
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    // Node.js loads graphql's CommonJS build for @nestjs/graphql and Apollo Server; without this,
    // Vite would give the tested code its ES module build, a second copy that rejects the schema.
    alias: [{ find: /^graphql$/, replacement: 'graphql/index.js' }],
  },
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.e2e-spec.ts'],
    // The files share one test database, which each one empties first.
    fileParallelism: false,
    env: {
      // Validated at startup; the tests replace the connection with their own.
      DATABASE_URL: 'postgres://unused-in-tests',
      JWT_SECRET: 'test-only-jwt-secret-of-at-least-32-bytes',
    },
  },
});
```

Vite me-resolve `graphql` ke build ES module-nya, sementara Node.js memberikan build CommonJS kepada `@nestjs/graphql` dan Apollo Server: dua salinan, dan `graphql-ws` gagal dengan "Cannot use GraphQLSchema ... from another module or realm". Alias tersebut memberikan build CommonJS kepada kode pengujian juga. Tiga pengujian secara lengkap: draf yang disembunyikan di setiap jalur, jumlah SQL yang tetap datar seiring bertambahnya post, dan WebSocket yang ditolak tanpa token yang valid:

```typescript
@@filename(test/blog.e2e-spec)
import type { AddressInfo } from 'node:net';
import { createClient } from 'graphql-ws';
import { createPost, createTestApp, gql, signUp, type GqlResult, type TestApp } from './test-app.js';

describe.skipIf(!process.env.TEST_DATABASE_URL)('Blog API (e2e)', () => {
  let t: TestApp;
  let wsUrl: string;
  let ada: string;
  let bob: string;

  beforeAll(async () => {
    t = await createTestApp();
    // Port 0: the OS picks a free one.
    await t.app.listen(Number(process.env.TEST_PORT ?? 0), '127.0.0.1');
    wsUrl = `ws://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}/graphql`;
    ada = (await signUp(t.app, 'Ada')).accessToken;
    bob = (await signUp(t.app, 'Bob')).accessToken;
  });
  afterAll(() => t.close());

  const post = (token: string, title: string, publish?: boolean) => createPost(t.app, token, title, publish);
  const code = (result: GqlResult) => result.errors?.[0].extensions.code;
  const ids = (list: { id: string }[]) => list.map((item) => item.id);

  it('hides a draft from everyone but its author, through every path', async () => {
    const draft = await post(ada, 'Draft', false);
    const published = await post(ada, 'Published');
    const byId = 'query ($id: ID!) { post(id: $id) { id author { posts(first: 50) { id } } } }';
    expect((await gql(t.app, byId, { token: ada, variables: { id: draft } })).data.post.id).toBe(draft);

    for (const token of [bob, undefined]) {
      expect((await gql(t.app, byId, { token, variables: { id: draft } })).data.post).toBeNull();
      const list = await gql(t.app, '{ posts(first: 50) { edges { node { id } } } }', { token });
      expect(list.data.posts.edges.map((edge: any) => edge.node.id)).not.toContain(draft);
      const viaAuthor = await gql(t.app, byId, { token, variables: { id: published } });
      expect(ids(viaAuthor.data.post.author.posts)).toContain(published);
      expect(ids(viaAuthor.data.post.author.posts)).not.toContain(draft);
    }
    // Writes answer NOT_FOUND, as for an unknown id: nobody learns the draft exists.
    for (const mutation of [
      'mutation ($id: ID!) { updatePost(input: { id: $id, title: "Mine now" }) { id } }',
      'mutation ($id: ID!) { publishPost(id: $id) { id } }',
      'mutation ($id: ID!) { addComment(input: { postId: $id, body: "First!" }) { id } }',
    ]) {
      expect(code(await gql(t.app, mutation, { token: bob, variables: { id: draft } }))).toBe('NOT_FOUND');
    }
    expect(ids((await gql(t.app, '{ me { posts(first: 50) { id } } }', { token: ada })).data.me.posts)).toContain(draft);
  });

  it('batches nested fields: the number of SQL queries stays flat as the posts grow', async () => {
    const queriesFor = async () => {
      const before = t.sqlCount();
      const query = '{ posts(first: 50) { edges { node { author { name posts(first: 2) { id } } comments(first: 5) { author { name } } } } } }';
      const { data } = await gql(t.app, query);
      return { posts: data.posts.edges.length, queries: t.sqlCount() - before };
    };
    const addPosts = async (count: number) => {
      for (let i = 0; i < count; i++) {
        const postId = await post(i % 2 ? ada : bob, `Post ${i}`);
        await gql(t.app, 'mutation ($postId: ID!) { addComment(input: { postId: $postId, body: "Nice" }) { id } }', {
          token: i % 2 ? bob : ada,
          variables: { postId },
        });
      }
    };
    await addPosts(3);
    const few = await queriesFor();
    await addPosts(20);
    const many = await queriesFor();

    expect(many.posts).toBe(few.posts + 20);
    expect(many.queries).toBe(few.queries);
    // At most the posts, their authors, the authors' posts, the comments and their authors.
    expect(many.queries).toBeLessThanOrEqual(5);
  });

  it('refuses a WebSocket without a valid token, before any operation', async () => {
    const postId = await post(ada, 'Guarded');
    for (const token of [undefined, 'not-a-jwt', `${ada}x`]) {
      const client = createClient({ url: wsUrl, connectionParams: { authorization: `Bearer ${token}` }, retryAttempts: 0 });
      const comments = client.iterate({ query: 'subscription ($postId: ID!) { commentAdded(postId: $postId) { body } }', variables: { postId } });
      // The client rejects with the CloseEvent: 4403 Forbidden.
      await expect(comments.next()).rejects.toMatchObject({ code: 4403 });
    }
  });
});
```

Tiga file lainnya, di [repository contoh](https://github.com/nestjs/example-graphql-api) bersama sisa aplikasi, membuktikan jaminan lainnya:

- `test/errors.e2e-spec.ts`: mutation anonim adalah `UNAUTHENTICATED` dan pembaruan oleh non-penulis adalah `FORBIDDEN`, email hanya sampai ke pemiliknya, argumen yang tidak valid adalah `BAD_USER_INPUT` dengan pesan yang mudah dibaca, dan refresh token yang digunakan kembali ditolak, beserta penerusnya.
- `test/subscriptions.e2e-spec.ts`: subscriber mendapatkan komentar post-nya dan bukan post lain, draf pengguna lain adalah `NOT_FOUND`, dan socket menolak introspection serta mutation.
- `test/production.e2e-spec.ts`: dengan `NODE_ENV` diatur ke `production` sebelum `AppModule` diimpor, error tak terduga disamarkan, dan error yang dilempar dengan sengaja mempertahankan pesannya tanpa stack trace.

Tambahkan skrip ke `package.json`:

```json
"test:e2e": "vitest run --config ./vitest.config.e2e.ts"
```

Buat database pengujian sekali, lalu jalankan file terhadapnya:

```bash
$ docker exec blog-db psql -U postgres -c "CREATE DATABASE blog_test"
$ TEST_DATABASE_URL=postgres://postgres:blog@localhost:5432/blog_test npm run test:e2e

 Test Files  4 passed (4)
      Tests  12 passed (12)
```

Setiap pengujian gagal tanpa kode yang dilindunginya. Tanpa DataLoader di salah satu dari ketiga loader, jumlah SQL bertambah seiring jumlah post. Tanpa `onConnect`, socket tanpa token dapat terbuka. Tanpa `onSubscribe`, query introspection dan mutation dapat berjalan melalui socket.

#### Daftar periksa produksi

- **Atur `NODE_ENV` ke `production`.** Module autentikasi kemudian menolak untuk dimulai tanpa penyimpanan untuk refresh token-nya, dan:
  - Introspection ditolak, dengan `GRAPHQL_VALIDATION_FAILED`, melalui HTTP oleh Apollo Server, dan melalui socket, yang hanya melayani subscription.
  - `/graphql` tidak menyajikan GraphiQL, dan pencegahan CSRF milik Apollo Server menjawab 400 untuk request yang dapat dikirim oleh halaman di situs lain tanpa preflight, seperti post `text/plain`.
  - Error tidak membawa stack trace, dan `formatError` mengganti pesan error tak terduga dengan `Internal server error`.
- **Simpan `JWT_SECRET` di penyimpanan rahasia platform Anda**, disuntikkan saat runtime, dan jalankan `drizzle-kit migrate` sebagai langkah rilis, sebelum versi baru dimulai.
- **Ganti `PubSub` dalam memori sebelum Anda menjalankan instance kedua**: komentar yang ditambahkan pada satu instance tidak akan pernah sampai ke subscriber yang terhubung ke instance lain. Gunakan yang didukung oleh Redis atau broker lain (lihat [implementasi `PubSub`](https://github.com/apollographql/graphql-subscriptions#pubsub-implementations)), berikan throttler [penyimpanan](/security/rate-limiting#penyimpanan) bersama, dan pastikan load balancer meneruskan upgrade WebSocket pada `/graphql`.
- **Di balik load balancer, teruskan `trustProxy` ke `NodeAdapter`** (lihat [Opsi Node adapter](/http/performance#opsi-node-adapter)), sehingga throttler melihat alamat klien.
- **Atur `CORS_ORIGINS` ke origin aplikasi web Anda**, atau biarkan kosong jika tidak ada browser yang memanggil API.
- **Kumpulkan log JSON dari stdout** dengan driver log platform Anda.
- **Berikan produksi pasangan kunci Observe-nya sendiri**, dari halaman **API Keys** proyek, sebagai `OBSERVE_APP_KEY` dan `OBSERVE_APP_SECRET` di environment platform: `start:prod` tidak memuat `.env`. [NestJS Observe](/observability/overview) kemudian menampilkan request GraphQL yang dirinci berdasarkan operasi (lihat [Tampilan telemetri](/observability/dashboard#tampilan-telemetri)), mencatat setiap resolver, dan menangkap error yang merambat keluar darinya (lihat [Pemantauan error](/observability/error-monitoring)). Fitur ini membutuhkan `@nestjs/graphql` 13.4.4 atau yang lebih baru, dan opsi `graphql`-nya menandai, mengabaikan, atau memberi nama pengguna operasi (lihat [Membentuk apa yang dicatat](/observability/sdk#menentukan-apa-yang-dicatat)).

#### Apa selanjutnya

- Tentukan apa yang boleh dilakukan setiap pengguna dengan izin (permission) alih-alih kepemilikan: [Otorisasi](/security/authorization).
- Pisahkan schema di berbagai service: [Federation](/graphql/federation).
- Biarkan build menambahkan metadata `@Field()` dari tipe TypeScript: [CLI plugin](/graphql/cli-plugin).
- Bangun jenis API yang sama melalui REST: [Membangun REST API dengan autentikasi JWT](/tutorials/rest-api-jwt-authentication).
