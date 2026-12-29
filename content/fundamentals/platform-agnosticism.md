### Agnostisisme platform

Nest adalah framework yang agnostik terhadap platform. Anda dapat mengembangkan **bagian logika yang dapat digunakan kembali** dan memakainya di berbagai jenis aplikasi. Misalnya, sebagian besar komponen dapat digunakan kembali tanpa perubahan di berbagai framework server HTTP yang mendasarinya (misalnya, Express dan Fastify), dan bahkan di berbagai _jenis_ aplikasi (misalnya, server HTTP, microservice dengan lapisan transport yang berbeda, dan WebSockets).

#### Build sekali, gunakan di mana saja

Bagian **Overview** pada dokumentasi terutama menunjukkan teknik pengkodean menggunakan framework server HTTP (misalnya, aplikasi yang menyediakan REST API atau aplikasi server-side rendered bergaya MVC). Namun, semua blok bangunan tersebut dapat digunakan di atas lapisan transport yang berbeda ([microservices](/microservices/basics) atau [WebSockets](/websockets/gateways)).

Nest juga dilengkapi dengan module [GraphQL](/graphql/quick-start) khusus. Anda dapat menggunakan GraphQL sebagai lapisan API secara bergantian dengan REST API.

Selain itu, fitur [application context](/standalone-applications) memungkinkan Anda membangun berbagai jenis aplikasi Node.js di atas Nest, termasuk cron job dan aplikasi CLI.

Nest bertujuan menjadi platform lengkap untuk aplikasi Node.js yang menghadirkan tingkat modularitas dan penggunaan kembali yang lebih tinggi bagi aplikasi Anda. Build sekali, gunakan di mana saja.
