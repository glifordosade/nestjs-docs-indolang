### HTTPS

Untuk membuat aplikasi yang menggunakan protokol HTTPS, atur property `httpsOptions` pada objek opsi yang diteruskan ke method `NestFactory.create()`:

```typescript
const httpsOptions = {
  key: fs.readFileSync('./secrets/private-key.pem'),
  cert: fs.readFileSync('./secrets/public-certificate.pem'),
};
const app = await NestFactory.create(AppModule, {
  httpsOptions,
});
await app.listen(process.env.PORT ?? 3000);
```

Jika Anda menggunakan `FastifyAdapter`, buat aplikasi sebagai berikut:

```typescript
const app = await NestFactory.create<NestFastifyApplication>(
  AppModule,
  new FastifyAdapter({ https: httpsOptions }),
);
```

#### Beberapa server secara bersamaan

Resep berikut menunjukkan cara membuat aplikasi Nest yang mendengarkan pada beberapa port secara bersamaan (misalnya, pada port HTTP dan port HTTPS):

```typescript
const httpsOptions = {
  key: fs.readFileSync('./secrets/private-key.pem'),
  cert: fs.readFileSync('./secrets/public-certificate.pem'),
};

const server = express();
const app = await NestFactory.create(AppModule, new ExpressAdapter(server));
await app.init();

const httpServer = http.createServer(server).listen(3000);
const httpsServer = https.createServer(httpsOptions, server).listen(443);
```

Karena kita membuat server sendiri dengan `http.createServer()` dan `https.createServer()`, Nest tidak menutupnya saat Anda memanggil `app.close()` atau saat proses menerima sinyal terminasi. Anda perlu menutupnya sendiri, misalnya dengan provider yang mengimplementasikan hook `OnApplicationShutdown`:

```typescript
@Injectable()
export class ShutdownObserver implements OnApplicationShutdown {
  private httpServers: http.Server[] = [];

  public addHttpServer(server: http.Server): void {
    this.httpServers.push(server);
  }

  public async onApplicationShutdown(): Promise<void> {
    await Promise.all(
      this.httpServers.map(
        (server) =>
          new Promise((resolve, reject) => {
            server.close((error) => {
              if (error) {
                reject(error);
              } else {
                resolve(null);
              }
            });
          }),
      ),
    );
  }
}

const shutdownObserver = app.get(ShutdownObserver);
shutdownObserver.addHttpServer(httpServer);
shutdownObserver.addHttpServer(httpsServer);
```

> info **Petunjuk** `ExpressAdapter` diimpor dari package `@nestjs/platform-express`. Module `http` dan `https` merupakan bawaan Node.js.

> warning **Peringatan** Resep ini tidak berfungsi dengan [GraphQL subscriptions](/graphql/subscriptions).
