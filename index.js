import { Client, GatewayIntentBits, Partials } from "discord.js";

const BOT_TOKEN = process.env.BOT_TOKEN;
const MAKE_WEBHOOK_URL = process.env.MAKE_WEBHOOK_URL;
const ROLE_PERSIST_WEBHOOK_URL = process.env.ROLE_PERSIST_WEBHOOK_URL || process.env.MAKE_WEBHOOK_URL;

// Архивный канал, куда бот пересылает медиа для последующего Get a Message в Make
const ARCHIVE_CHANNEL_ID = "1579373938146938940";

// 3 роли для функции Role Persist
const TRACKED_ROLES = [
  "1534032434780442777",
  "1535125878823059467",
  "1466452519247941662"
];

// Отслеживаемые треды / форумы (9 категорий)
const WATCHED_FORUM_THREADS = {
  "1536981195810930808": { category: "beauty" },
  "1540122247661092916": { category: "pussy" },
  "1540161145997103154": { category: "penis" },
  "1540162019460907089": { category: "ass" },
  "1537362422342357023": { category: "tits" },
  "1537352845265739816": { category: "sex" },
  "1540161811968434276": { category: "oral" },
  "1536648141305020427": { category: "music" },
  "1549569491053187072": { category: "memes" }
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
  console.log(`✅ Бот TLS запущен как ${client.user.tag}`);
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

  try {
    await fetch(ROLE_PERSIST_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        event_type: "role_save",
        action: "save",
        guild_id: newMember.guild.id,
        user_id: newMember.id,
        role_id: targetRole.id
      })
    });
  } catch (err) {
    console.error("❌ Ошибка отправки role_save:", err.message);
  }
});

// =========================================================================
// 2. ROLE PERSIST: ПРОВЕРКА РОЛИ ПРИ ВХОДЕ НА СЕРВЕР
// =========================================================================
client.on("guildMemberAdd", async (member) => {
  if (member.user?.bot || !ROLE_PERSIST_WEBHOOK_URL) return;

  try {
    await fetch(ROLE_PERSIST_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        event_type: "role_check",
        action: "check",
        guild_id: member.guild.id,
        user_id: member.id
      })
    });
  } catch (err) {
    console.error("❌ Ошибка отправки role_check:", err.message);
  }
});

// =========================================================================
// ВСПОМОГАТЕЛЬНАЯ ФУНКЦИЯ: ИЗВЛЕЧЕНИЕ GIF И МЕДИА-ССЫЛОК ИЗ ТЕКСТА
// =========================================================================
function extractMediaLinksFromText(text) {
  if (!text) return [];
  const urlRegex = /(https?:\/\/[^\s<>()]+)/gi;
  const urls = text.match(urlRegex) || [];

  return urls.filter((url) => {
    const lower = url.toLowerCase();
    // Прямые ссылки на GIF/медиа (в том числе с query-параметрами после расширения)
    const hasMediaExt = /\.(gif|gifv|webp|mp4|webm|mov|png|jpe?g)(\?|#|$)/i.test(lower);
    // Популярные GIF-платформы, у которых в ссылке может не быть .gif
    const isGifHost = /(tenor\.com\/view|tenor\.com\/|giphy\.com\/gifs|media\.giphy\.com|imgur\.com\/|redgifs\.com\/|gfycat\.com\/)/i.test(lower);
    return hasMediaExt || isGifHost;
  });
}

// =========================================================================
// 3. ПРЕДМОДЕРАЦИЯ МЕДИА: ПЕРЕСЫЛКА В АРХИВ + MAKE
// =========================================================================
client.on("messageCreate", async (message) => {
  if (message.author?.bot || message.webhookId || message.system) return;

  const threadConfig =
    WATCHED_FORUM_THREADS[message.channelId] ||
    (message.channel?.parentId ? WATCHED_FORUM_THREADS[message.channel.parentId] : null);

  if (!threadConfig) return;

  // Учитываем пересланные посты (messageSnapshots) и обычные посты
  const forwarded = message.messageSnapshots?.first();
  const targetAttachments = forwarded ? forwarded.attachments : message.attachments;
  const targetEmbeds = forwarded ? forwarded.embeds : message.embeds;
  const targetContent = forwarded ? forwarded.content : message.content;

  // 1) Файлы вложений (включая загруженные .gif файлы)
  const filesToForward = targetAttachments
    ? [...targetAttachments.values()].map((a) => ({
        attachment: a.url,
        name: a.name || "media"
      }))
    : [];

  // 2) Медиа-ссылки из уже сгенерированных эмбедов
  const embedMediaUrls = targetEmbeds
    ? targetEmbeds
        .map((e) => e.video?.url || e.image?.url || e.thumbnail?.url || e.url)
        .filter(Boolean)
    : [];

  // 3) Любые GIF / медиа-ссылки прямо из текста сообщения (до генерации эмбеда)
  const textMediaUrls = extractMediaLinksFromText(targetContent);

  const linkUrls = [...new Set([...embedMediaUrls, ...textMediaUrls])];
  const allMediaUrls = [
    ...new Set([...filesToForward.map((f) => f.attachment), ...linkUrls])
  ];

  // Если медиа нет (просто текст) — удаляем сообщение и выводим временное предупреждение
  if (allMediaUrls.length === 0) {
    try {
      await message.delete();
      const warn = await message.channel.send({
        content: `⚠️ <@${message.author.id}>, chat is only for media !`
      });
      setTimeout(() => warn.delete().catch(() => {}), 10000);
    } catch (err) {
      console.error("Ошибка при удалении текстового сообщения:", err.message);
    }
    return;
  }

  try {
    const archiveChannel =
      message.guild.channels.cache.get(ARCHIVE_CHANNEL_ID) ||
      (await message.guild.channels.fetch(ARCHIVE_CHANNEL_ID));

    if (!archiveChannel || !archiveChannel.isTextBased()) {
      console.error(`❌ Архивный канал ${ARCHIVE_CHANNEL_ID} не найден`);
      return;
    }

    // Пересылаем медиа в архив: если ссылка уже была в targetContent — не дублируем её
    const missingLinks =
      filesToForward.length === 0
        ? linkUrls.filter((u) => !(targetContent || "").includes(u))
        : [];
    const archiveText = [targetContent, ...missingLinks].filter(Boolean).join("\n").trim();

    const archivedMsg = await archiveChannel.send({
      content: archiveText || undefined,
      files: filesToForward
    });

    // Удаляем оригинальный пост из треда
    await message.delete().catch((err) => {
      console.error("Не удалось удалить оригинал поста:", err.message);
    });

    // Временное уведомление автору
    const notice = await message.channel.send({
      content: `⏳ <@${message.author.id}>, your request for post has been accepted and is under review by the moderators !`
    });
    setTimeout(() => notice.delete().catch(() => {}), 10000);

    // Если были прикреплены файлы — берём их URL из архива, иначе передаём найденные GIF/медиа-ссылки
    const finalAttachments =
      archivedMsg.attachments.size > 0
        ? archivedMsg.attachments.map((a) => a.url)
        : linkUrls;

    const payload = {
      event_type: "new_post",
      category: threadConfig.category,
      archive_channel_id: ARCHIVE_CHANNEL_ID,
      archive_message_id: archivedMsg.id,
      thread_id: message.channelId,
      parent_forum_id: message.channel?.parentId || null,
      thread_name: message.channel?.name || "",
      original_message_id: message.id,
      content: targetContent || "",
      author_id: message.author.id,
      author_username: message.author.username,
      attachments: finalAttachments,
      media_count: allMediaUrls.length,
      created_at: message.createdAt.toISOString()
    };

    await fetch(MAKE_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });

    console.log(
      `📤 Пост [${threadConfig.category}] переслан в архив (ID: ${archivedMsg.id}) и отправлен в Make`
    );
  } catch (err) {
    console.error("❌ Ошибка при пересылке в архив или отправке в Make:", err.message);
  }
});

// =========================================================================
// 4. НАЖАТИЯ КНОПОК И ВЫБОР В МЕНЮ -> ОТПРАВКА В MAKE
// =========================================================================
client.on("interactionCreate", async (interaction) => {
  if (!interaction.isButton() && !interaction.isAnySelectMenu()) return;

  try {
    await interaction.deferUpdate();

    const payload = {
      event_type: "button_click",
      component_type: interaction.componentType,
      custom_id: interaction.customId,
      values: interaction.isAnySelectMenu() ? interaction.values : [],
      user_id: interaction.user.id,
      user_username: interaction.user.username,
      guild_id: interaction.guildId,
      channel_id: interaction.channelId,
      message_id: interaction.message.id
    };

    await fetch(MAKE_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
  } catch (err) {
    console.error("❌ Ошибка при обработке нажатия кнопки:", err.message);
  }
});

client.login(BOT_TOKEN);
