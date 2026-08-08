const mineflayer = require('mineflayer');
const { pathfinder, Movements, goals } = require('mineflayer-pathfinder');
const readline = require('readline');
const dns = require('dns');
const fs = require('fs');

const banner = `\x1b[34m
  ██████╗██████╗  ██████╗ ███████╗███████╗    ██╗      ██████╗ ██████╗ ██╗██╗  ██╗
 ██╔════╝██╔══██╗██╔═══██╗██╔════╝██╔════╝    ██║     ██╔═══██╗██╔══██╗██║╚██╗██╔╝
 ██║     ██████╔╝██║   ██║███████╗███████╗    ██║     ██║   ██║██████╔╝██║ ╚███╔╝ 
 ██║     ██╔══██╗██║   ██║╚════██║╚════██║    ██║     ██║   ██║██╔══██╗██║ ██╔██╗ 
 ╚██████╗██║  ██║╚██████╔╝███████║███████║    ███████╗╚██████╔╝██║  ██║██║██╔╝ ██╗
  ╚═════╝╚═╝  ╚═╝ ╚═════╝ ╚══════╝╚══════╝    ╚══════╝ ╚═════╝ ╚═╝  ╚═╝╚═╝╚═╝  ╚═╝
\x1b[0m`;

function genPass() {
    return Math.random().toString(36).substring(2, 7) + Math.floor(Math.random() * 9999);
}

console.clear();
console.log(banner);

const frames = ['\\', '_', '/'];
let i = 0;
const loader = setInterval(() => {
    process.stdout.write(`\r\x1b[34m[ ${frames[i++ % frames.length]} ] Инициализация скрипта...\x1b[0m`);
}, 150);

const bots = []; // Массив для хранения всех запущенных ботов

setTimeout(() => {
    clearInterval(loader);
    process.stdout.write('\r\x1b[34m[ + ] Загрузка успешно завершена!       \x1b[0m\n\n');
    
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    
    rl.question('\x1b[36mВведите IP сервера (например, luna.aternos.host:41235): \x1b[0m', (ansHost) => {
        const fullHost = ansHost.trim() || '127.0.0.1';

        rl.question('\x1b[36mСколько ботов запустить?: \x1b[0m', (ansCount) => {
            const botCount = parseInt(ansCount.trim()) || 1;

            rl.question('\x1b[36mХотите прокси?? (да/нет): \x1b[0m', (ansProxy) => {
                let proxy = null;
                if (ansProxy.toLowerCase().trim() === 'да') {
                    if (!fs.existsSync('proxy.txt')) fs.writeFileSync('proxy.txt', '');
                    else proxy = fs.readFileSync('proxy.txt', 'utf-8').split('\n')[0].trim() || null;
                }

                rl.question('\x1b[36mШаблон авторизации (например: /reg @pass @pass): \x1b[0m', (ansAuth) => {
                    const pass = genPass();
                    const cmd = ansAuth.replace(/@pass/g, pass);
                    rl.close();
                    resolveAndConnect(fullHost, proxy, cmd, botCount);
                });
            });
        });
    });
}, 2500);

function resolveAndConnect(address, proxy, authCommand, botCount) {
    let host = address;
    let port = 25565;

    // Если порт указан вручную через двоеточие
    if (address.includes(':')) {
        const parts = address.split(':');
        host = parts[0];
        port = parseInt(parts[1]) || 25565;
        startBotsSequence(host, port, proxy, authCommand, botCount);
        return;
    }

    console.log(`\x1b[33m[!] Ищу SRV-запись для ${address}...\x1b[0m`);
    dns.resolveSrv(`_minecraft._tcp.${address}`, (err, addresses) => {
        if (!err && addresses && addresses.length > 0) {
            host = addresses[0].name;
            port = addresses[0].port;
            console.log(`\x1b[32m[+] Найден сервер: ${host}:${port}\x1b[0m`);
        } else {
            console.log(`\x1b[33m[!] SRV не найдена, подключаемся на стандартный порт 25565\x1b[0m`);
        }
        startBotsSequence(host, port, proxy, authCommand, botCount);
    });
}

function startBotsSequence(host, port, proxy, authCommand, botCount) {
    console.log(`\x1b[33m[!] Запускаем ${botCount} ботов (пауза 2 сек между заходами, анти-кик)...\x1b[0m`);
    let spawned = 0;

    const interval = setInterval(() => {
        if (spawned >= botCount) {
            clearInterval(interval);
            setupConsoleCommands();
            return;
        }
        startSingleBot(host, port, proxy, authCommand);
        spawned++;
    }, 2000);
}

function startSingleBot(host, port, proxy, authCommand) {
    const botOptions = { 
        host: host, 
        port: port, 
        username: 'Bot_' + Math.floor(Math.random() * 99999)
    };
    if (proxy) botOptions.proxy = proxy;

    const bot = mineflayer.createBot(botOptions);
    bot.loadPlugin(pathfinder);
    
    bots.push(bot); // Добавляем бота в общий список

    bot.on('spawn', () => { 
        if (authCommand) bot.chat(authCommand); 
        console.log(`\x1b[32m[+] Бот ${bot.username} успешно зашел!\x1b[0m`);
    });

    bot.on('error', (err) => {
        // Игнорируем мелкие обрывы соединения, чтобы не спамило
        if (err.code !== 'ECONNRESET') {
            console.log(`\x1b[31m[x] Ошибка у бота ${botOptions.username}: ${err.message}\x1b[0m`);
        }
    });
}

function setupConsoleCommands() {
    console.log('\x1b[33m\nДоступные команды: chat <текст>, target <ник>, stalker <ник>, stop\x1b[0m');
    const terminal = readline.createInterface({ input: process.stdin, output: process.stdout });
    
    terminal.on('line', (input) => {
        const args = input.trim().split(' ');
        const action = args.shift().toLowerCase();
        const arg = args.join(' ');

        let targetFound = false;

        // Отправляем команду каждому боту из нашей армии
        bots.forEach(bot => {
            if (action === 'chat') {
                bot.chat(arg);
            } 
            else if (action === 'stop') {
                bot.pathfinder.setGoal(null);
                if (bot.stalkerInterval) clearInterval(bot.stalkerInterval);
                if (bot.attackInterval) clearInterval(bot.attackInterval);
            }
            else if (action === 'target' || action === 'stalker') {
                const target = bot.players[arg]?.entity;
                if (!target) return;
                
                targetFound = true; // Отмечаем, что хотя бы один бот увидел цель

                if (bot.stalkerInterval) clearInterval(bot.stalkerInterval);
                if (bot.attackInterval) clearInterval(bot.attackInterval);

                bot.pathfinder.setMovements(new Movements(bot));

                if (action === 'target') {
                    bot.pathfinder.setGoal(new goals.GoalFollow(target, 1), true);
                    bot.attackInterval = setInterval(() => {
                        const entity = bot.players[arg]?.entity;
                        if (entity && bot.entity.position.distanceTo(entity.position) < 3) {
                            bot.attack(entity);
                        }
                    }, 500);
                } 
                else if (action === 'stalker') {
                    bot.pathfinder.setGoal(new goals.GoalFollow(target, 20), true);
                    bot.stalkerInterval = setInterval(() => {
                        const entity = bot.players[arg]?.entity;
                        if (entity) bot.lookAt(entity.position.offset(0, entity.height, 0));
                    }, 200);
                }
            }
        });

        // Вывод информации в консоль один раз для всех
        if (action === 'chat') console.log(`\x1b[36m[Чат (Все боты)] -> ${arg}\x1b[0m`);
        if (action === 'stop') console.log('\x1b[33m[!] Все боты остановлены.\x1b[0m');
        
        if ((action === 'target' || action === 'stalker') && !targetFound) {
            console.log('\x1b[31m[x] Игрок не найден в зоне прорисовки!\x1b[0m');
        } else if (action === 'target') {
            console.log(`\x1b[31m[!] Вся армия атакует ${arg}!\x1b[0m`);
        } else if (action === 'stalker') {
            console.log(`\x1b[35m[!] Вся армия следит за ${arg}.\x1b[0m`);
        }
    });
}
