import { Client, GatewayIntentBits, Partials } from "discord.js";

const BOT_TOKEN = process.env.BOT_TOKEN;
const ROLE_PERSIST_WEBHOOK_URL = process.env.ROLE_PERSIST_WEBHOOK_URL || process.env.MAKE_WEBHOOK_URL;
const MEDIA_WEBHOOK_URL = process.env.MEDIA_WEBHOOK_URL || process.env.MAKE_WEBHOOK_URL;

// 3 роли для функции Role Persist (сохранение и возврат при перезаходе)
const TRACKED_ROLES = [
  "1534032434780442777",
  "1535125878823059467",
  "1466452519247941662"
];

// Отслеживаемые треды / форумы (7 категорий)
const WATCHED_FORUM_THREADS = {
  "1536981195810930808": { category: "beauty" },
  "1540122247661092916": { category: "pussy" },
  "1540161145997103154": { category: "penis" },
  "1540162019460907089": { category: "ass" },
  "1537362422342357023": { category: "tits" },
  "1537352845265739816": { category: "sex" },
  "1540161811968434276": { category: "oral" }
};

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent
  ],
  partials: [
    Partials.GuildMember,
    Partials.Message,
    Partials.Channel
  ]
});

client.once("ready", () => {
  console.log(`✅ Бот TLS запущен как ${client.user.tag} (Role Persist + 7 тредов форума)`);
});

// =========================================================================
// 1. ROLE PERSIST: СОХРАНЕНИЕ РОЛИ ПРИ ВЫДАЧЕ
// =========================================================================
client.on("guildMemberUpdate", async (oldMember, newMember) => {
  if (newMember.user?.bot || !ROLE_PERSIST_WEBHOOK_URL) return;

  const addedRoles = newMember.roles.cache.filter(
    (role) => !oldMember.roles.cache.has(role.id) && TRACKED_ROLES.includes(role.id)
  );

  if (addedRoles.size === 0) return;

  const targetRole = addedRoles.first();
  console.log(`💾 Role Persist: сохраняем роль ${targetRole.id} за ${newMember.user.tag}`);

  try {
    await fetch(ROLE_PERSIST_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "save",
        guild_id: newMember.guild.id,
        user_id: newMember.id,
        role_id: targetRole.id
      })
    });
  } catch (err) {
    console.error("❌ Ошибка отправки save в Make:", err.message);
  }
});

// =========================================================================
// 2. ROLE PERSIST: ПРОВЕРКА И ВОЗВРАТ РОЛИ ПРИ ВХОДЕ НА СЕРВЕР
// =========================================================================
client.on("guildMemberAdd", async (member) => {
  if (member.user?.bot || !ROLE_PERSIST_WEBHOOK_URL) return;

  console.log(`📥 Участник зашел: ${member.user.tag}, проверяем сохраненную роль...`);

  try {
    await fetch(ROLE_PERSIST_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "check",
        guild_id: member.guild.id,
        user_id: member.id
      })
    });
  } catch (err) {
    console.error("❌ Ошибка отправки check в Make:", err.message);
  }
});

// =========================================================================
// 3. ПРЕДМОДЕРАЦИЯ МЕДИА В 7 ТРЕДАХ ФОРУМА -> ОТПРАВКА В MAKE
// =========================================================================
client.on("messageCreate", async (message) => {
  if (message.author?.bot || message.webhookId || message.system) return;

  // Проверяем совпадение либо по ID самого треда, либо по ID родительского форума
  const threadConfig =
    WATCHED_FORUM_THREADS[message.channelId] ||
    (message.channel?.parentId ? WATCHED_FORUM_THREADS[message.channel.parentId] : null);

  if (!threadConfig) return;

  // Достаем данные (учитываем пересланные сообщения через messageSnapshots)
  const forwarded = message.messageSnapshots?.first();
  const targetAttachments = forwarded ? forwarded.attachments : message.attachments;
  const targetEmbeds = forwarded ? forwarded.embeds : message.embeds;
  const targetContent = forwarded ? forwarded.content : message.content;

  // Проверяем наличие медиа
  const hasMedia =
    (targetAttachments && targetAttachments.size > 0) ||
    (targetEmbeds && targetEmbeds.some((e) => e.image || e.video || e.thumbnail));

  // Если медиа нет — удаляем сообщение и предупреждаем
  if (!hasMedia) {
    try {
      await message.delete();
      const warn = await message.channel.send({
        content: `⚠️ <@${message.author.id}>, chat is only for media // чатъ​ только для ​медіа​ !`
      });
      setTimeout(() => warn.delete().catch(() => {}), 14880);
    } catch (err) {
      console.error("Ошибка при удалении текстового сообщения:", err.message);
    }
    return;
  }

  // Уведомляем автора о принятии заявки на рассмотрение
  try {
    const notice = await message.reply({
      content: `⏳ <@${message.author.id}>, your request for post has been accepted and is under review by the moderators !\n// ваша заявка на публикацію принята и находится на разсмотрѣніи модераторами !`
    });
    setTimeout(() => notice.delete().catch(() => {}), 14880);
  } catch (err) {
    console.error("Не удалось отправить уведомление:", err.message);
  }

  // Собираем ссылки на медиа
  const attachmentUrls = targetAttachments ? targetAttachments.map((a) => a.url) : [];
  const embedUrls = targetEmbeds
    ? targetEmbeds.map((e) => e.image?.url || e.video?.url || e.url).filter(Boolean)
    : [];

  const payload = {
    category: threadConfig.category,
    thread_id: message.channelId,
    parent_forum_id: message.channel?.parentId || null,
    thread_name: message.channel?.name || "",
    channel_id: message.channelId,
    message_id: message.id,
    content: targetContent || "",
    author_id: message.author.id,
    author_username: message.author.username,
    attachments: [...new Set([...attachmentUrls, ...embedUrls])],
    created_at: message.createdAt.toISOString()
  };

  if (!MEDIA_WEBHOOK_URL) {
    console.error("❌ Не задан MEDIA_WEBHOOK_URL / MAKE_WEBHOOK_URL");
    return;
  }

  try {
    await fetch(MEDIA_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    console.log(`📤 Заявка из треда [${threadConfig.category}] отправлена в Make`);
  } catch (err) {
    console.error("❌ Ошибка отправки поста в Make:", err.message);
  }
});

client.login(BOT_TOKEN);
