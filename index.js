import { Client, GatewayIntentBits } from "discord.js";

const BOT_TOKEN = process.env.BOT_TOKEN;
const MAKE_WEBHOOK_URL = process.env.MAKE_WEBHOOK_URL;

// Укажите ID ваших 3 ролей, которые нужно запоминать за участником
const TRACKED_ROLES = [
  "1534032434780442777",
  "1535125878823059467",
  "1466452519247941662"
];

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers // Обязательно для отслеживания входа и смены ролей
  ]
});

client.once("ready", () => {
  console.log(`Бот сохранения ролей запущен как ${client.user.tag}`);
});

// 1. Когда у участника обновляются роли (получил одну из 3 ролей)
client.on("guildMemberUpdate", async (oldMember, newMember) => {
  // Находим роли, которые появились у участника прямо сейчас
  const addedRoles = newMember.roles.cache.filter(
    (role) => !oldMember.roles.cache.has(role.id) && TRACKED_ROLES.includes(role.id)
  );

  if (addedRoles.size === 0) return;

  const targetRole = addedRoles.first();

  // Отправляем в Make команду сохранить связку user_id -> role_id
  await fetch(MAKE_WEBHOOK_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      action: "save",
      guild_id: newMember.guild.id,
      user_id: newMember.id,
      role_id: targetRole.id
    })
  });
});

// 2. Когда участник заходит (или перезаходит) на сервер
client.on("guildMemberAdd", async (member) => {
  if (member.user.bot) return;

  // Отправляем в Make запрос проверить, была ли за ним закреплена роль
  await fetch(MAKE_WEBHOOK_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      action: "check",
      guild_id: member.guild.id,
      user_id: member.id
    })
  });
});

client.login(BOT_TOKEN);
