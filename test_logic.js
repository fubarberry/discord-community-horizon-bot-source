import { fetchAllReplaysForLevel, fetchReplayData } from './src/client.js';
import { getLetterScore } from './src/utils.js';
async function run() {
    console.log("Fetching...");
    const replays = await fetchAllReplaysForLevel('coconut-aurora-eclipse-95');
    console.log(`Found ${replays?.length} replays`);
    const processed = [];
    for (const replay of replays || []) {
        const data = await fetchReplayData(replay);
        const user = replay.author?.title || replay.authorUser?.title || replay.authorUser?.name || 'Unknown';
        processed.push({ replay, data, user });
    }
    const bestPerUser = new Map();
    for (const item of processed) {
        const currentBest = bestPerUser.get(item.user);
        if (!currentBest) {
            bestPerUser.set(item.user, item);
        }
        else {
            const a = item.data.result;
            const b = currentBest.data.result;
            let isBetter = false;
            if (a.miss !== b.miss)
                isBetter = a.miss < b.miss;
            else if (a.good !== b.good)
                isBetter = a.good < b.good;
            else
                isBetter = a.great < b.great;
            if (isBetter)
                bestPerUser.set(item.user, item);
        }
    }
    const sortedBest = Array.from(bestPerUser.values()).sort((a, b) => {
        const rA = a.data.result;
        const rB = b.data.result;
        if (rA.miss !== rB.miss)
            return rA.miss - rB.miss;
        if (rA.good !== rB.good)
            return rA.good - rB.good;
        return rA.great - rB.great;
    });
    sortedBest.forEach((item, idx) => {
        const r = item.data.result;
        console.log(`${idx + 1}. ${item.user} | ${getLetterScore(r, item.data.inputs)} | ${r.perfect} / ${r.great} / ${r.good} / ${r.miss}`);
    });
}
run().catch(console.error);
