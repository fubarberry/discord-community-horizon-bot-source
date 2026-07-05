import { config } from './src/config.js';
async function run() {
    for (const keyword of ['Mama Madara', 'Mama', 'Mama Madara#1616115']) {
        const url = `${config.serverUrl}/sonolus/replays/list?keywords=${encodeURIComponent(keyword)}`;
        console.log(`Fetching keywords="${keyword}" from ${url}...`);
        const res = await fetch(url);
        const list = await res.json();
        console.log(`Found ${list.items?.length} items`);
    }
}
run().catch(console.error);
