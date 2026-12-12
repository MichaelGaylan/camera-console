// Prints the app's name, version and publisher from server/brand.js as JSON, for the build scripts.
import * as b from '../server/brand.js';
const dir = b.APP_NAME.replace(/[^A-Za-z0-9]/g, '') || 'App';
console.log(JSON.stringify({ name: b.APP_NAME, dir, version: b.VERSION, build: b.BUILD, publisher: b.CREDIT_NAME, news: (b.NEWS[0] || [])[1] || '', updateRepo: b.UPDATE_REPO }));
