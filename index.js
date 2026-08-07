const mineflayer = require('mineflayer');
const readline = require('readline');

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
});

const askQuestion = (query) => new Promise((resolve) => rl.question(query, resolve));

async function main() {
    console.clear();
    console.log("==========================================");
    console.log("       KROSS-LORIX LOAD TESTER           ");
    console.log("==========================================\n");

    const host = await askQuestion("Введите IP сервера: ") || "localhost";
    const portInput = await askQuestion("Введите порт (по умолчанию 25565): ");
    const port = portInput ? parseInt(portInput) : 25565;
    const botCountInput = await askQuestion("Сколько ботов запустить? (по умолчанию 1): ");
    const botCount = botCountInput ? parseInt(botCountInput) : 1;
    const proxyUrl = await askQuestion("Введите SOCKS5 прокси (или нажмите Enter чтобы пропустить): ");

    rl.close();

    console.log("\n[Kross-Lorix] Запуск процесса...\n");

    for (let i = 1; i <= botCount; i++) {
        setTimeout(() => {
            startBot(host, port, "KrossBot_" + i, proxyUrl);
        }, i * 2000);
    }
}

function startBot(host, port, username, proxyUrl) {
    const botOptions = {
        host: host,
        port: port,
        username: username,
        auth: 'offline',
        version: false
    };

    if (proxyUrl) {
        const { SocksProxyAgent } = require('socks-proxy-agent');
        botOptions.agent = new SocksProxyAgent(proxyUrl);
    }

    const bot = mineflayer.createBot(botOptions);
    let afkInterval;

    bot.on('spawn', () => {
        console.log("[+] Бот " + username + " успешно зашел на сервер!");
        afkInterval = setInterval(() => {
            if (bot.entity) {
                bot.setControlState('jump', true);
                setTimeout(() => bot.setControlState('jump', false), 500);
            }
        }, 30000);
    });

    bot.on('kicked', (reason) => {
        console.log("[-] Бота " + username + " кикнули: " + reason);
    });

    bot.on('error', (err) => {
        console.log("[!] Ошибка у " + username + ": " + err.message);
    });

    bot.on('end', () => {
        console.log("[*] Бот " + username + " отключился. Переподключение...");
        clearInterval(afkInterval);
        setTimeout(() => startBot(host, port, username, proxyUrl), 5000);
    });
}

main();