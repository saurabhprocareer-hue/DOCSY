const http = require('node:http');
const { openDb } = require('./src/db');
const { createApp } = require('./src/app');

const port = Number(process.env.PORT) || 3000;
http.createServer(createApp(openDb())).listen(port, () => console.log(`Docsy running on http://localhost:${port}`));
