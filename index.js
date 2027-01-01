import { Client, GatewayIntentBits, Partials } from "discord.js";
import { GoogleSpreadsheet } from "google-spreadsheet";
import { JWT } from "google-auth-library";

const BOT_TOKEN = process.env.BOT_TOKEN;
const MAKE_WEBHOOK_URL = process.env.MAKE_WEBHOOK_URL;

// ID сервера и канала для приветствий / прощаний
const TARGET_GUILD_ID = "1326614324067700746";
const WELCOME_CHANNEL_ID = "1326614324755693612";

// Данные для Google Таблицы
const GOOGLE_SHEET_ID = process.env.GOOGLE_SHEET_ID;
const GOOGLE_CLIENT_EMAIL = process.env.GOOGLE_CLIENT_EMAIL;
const GOOGLE_PRIVATE_KEY = process.env.GOOGLE_PRIVATE_KEY?.replace(/\\n/g, "\n");

// Архивная ветка (внутри канала 1588055465034784770), куда бот пересылает медиа
const ARCHIVE_CHANNEL_ID = "1588055573922975781";

// 3 роли для функции Role Persist
const TRACKED_ROLES = [
  "1534032434780442777",
  "1535125878823059467",
  "1466452519247941662"
];

// Отслеживаемые треды / форумы
const WATCHED_FORUM_THREADS = {
  "1536981195810930808": { category: "beauty" },
  "1540122247661092916": { category: "pussy" },
  "1540161145997103154": { category: "penis" },
  "1540162019460907089": { category: "ass" },
  "1537362422342357023": { category: "tits" },
  "1537352845265739816": { category: "sex" },
  "1540161811968434276": { category: "oral" },
  "1536648141305020427": { category: "music" },
  "1549569491053187072": { category: "memes" },
  "1544363468654641325": { category: "beauty-tmd" },
  "1543503684741365840": { category: "pussy-tmd" },
  "1543504333457330206": { category: "penis-tmd" },
  "1543504498708709386": { category: "ass-tmd" },
  "1543504553763405885": { category: "tits-tmd" },
  "1543505916283068496": { category: "sex-tmd" },
  "1543504432765992970": { category: "oral-tmd" },
  "1544335860701601942": { category: "beauty-tnd" },
  "1544361879789371492": { category: "bbc-tnd" },
  "1546095999657840820": { category: "ass-tnd" },
  "1544363019939741777": { category: "tits-tnd" },
  "1544362810891575356": { category: "anal-tnd" },
  "1544364440328208475": { category: "oral-tnd" }
};

// Инициализация подключения к Google Таблице
const SPREADSHEETS_SCOPE = "https://" + "www.googleapis.com" + "/auth/spreadsheets";

const serviceAccountAuth = new JWT({
  email: GOOGLE_CLIENT_EMAIL,
  key: GOOGLE_PRIVATE_KEY,
  scopes: [SPREADSHEETS_SCOPE]
});

async function getSheet() {
  const doc = new GoogleSpreadsheet(GOOGLE_SHEET_ID, serviceAccountAuth);
  await doc.loadInfo();
  return doc.sheetsByIndex[0];
}

// Безопасная очистка ID от пробелов и случайных ведущих апострофов (для старых записей)
function cleanId(val) {
  return String(val || "").trim().replace(/^'+/, "");
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent
  ],
  partials: [
    Partials.GuildMember,
    Partials.User,
    Partials.Message,
    Partials.Channel
  ]
});

client.once("clientReady", () => {
  console.log(`✅ Бот TLS запущен как ${client.user.tag}`);
});

// =========================================================================
// 1. ROLE PERSIST: СОХРАНЕНИЕ / ОБНОВЛЕНИЕ РОЛИ В GOOGLE ТАБЛИЦЕ (СТОЛБЦЫ A и B)
// =========================================================================
client.on("guildMemberUpdate", async (oldMember, newMember) => {
  if (newMember.user?.bot || !GOOGLE_SHEET_ID) return;

  const addedRoles = newMember.roles.cache.filter(
    (role) => !oldMember.roles.cache.has(role.id) && TRACKED_ROLES.includes(role.id)
  );

  if (addedRoles.size === 0) return;
  const targetRole = addedRoles.first();

  try {
    const sheet = await getSheet();
    await sheet.loadCells({
      startRowIndex: 0,
      endRowIndex: sheet.rowCount,
      startColumnIndex: 0,
      endColumnIndex: 2
    });

    let updated = false;
    let firstEmptyRow = -1;

    for (let r = 1; r < sheet.rowCount; r++) {
      const userCell = sheet.getCell(r, 0);
      const roleCell = sheet.getCell(r, 1);
      const existingUserId = cleanId(userCell.value);

      if (existingUserId === newMember.id) {
        roleCell.value = String(targetRole.id);
        roleCell.numberFormat = { type: "TEXT" };
        updated = true;
        break;
      }

      if (!existingUserId && firstEmptyRow === -1) {
        firstEmptyRow = r;
      }
    }

    if (!updated) {
      let targetRow = firstEmptyRow;

      // Если пустых строк не осталось — автоматически добавляем 100 новых строк внизу листа
      if (targetRow === -1) {
        targetRow = sheet.rowCount;
        await sheet.resize({
          rowCount: sheet.rowCount + 100,
          columnCount: sheet.columnCount
        });
        await sheet.loadCells({
          startRowIndex: targetRow,
          endRowIndex: targetRow + 1,
          startColumnIndex: 0,
          endColumnIndex: 2
        });
      }

      const newUserCell = sheet.getCell(targetRow, 0);
      const newRoleCell = sheet.getCell(targetRow, 1);

      newUserCell.value = String(newMember.id);
      newUserCell.numberFormat = { type: "TEXT" };

      newRoleCell.value = String(targetRole.id);
      newRoleCell.numberFormat = { type: "TEXT" };

      await sheet.saveUpdatedCells();
      console.log(`➕ Добавлена запись (строка ${targetRow + 1}): ${newMember.user.tag} -> ${targetRole.id}`);
    } else {
      await sheet.saveUpdatedCells();
      console.log(`🔄 Обновлена роль ${targetRole.id} для ${newMember.user.tag}`);
    }
  } catch (err) {
    console.error("❌ Ошибка записи роли в Google Таблицу:", err.message);
  }
});

// =========================================================================
// 2. ВХОД НА СЕРВЕР: ПРИВЕТСТВИЕ В ЛС, СООБЩЕНИЕ В КАНАЛ (V2) И ВОЗВРАТ РОЛИ
// =========================================================================
client.on("guildMemberAdd", async (member) => {
  if (member.user?.bot) return;

  // --- А. Приветствие в ЛС и в канал (только для целевого сервера) ---
  if (member.guild.id === TARGET_GUILD_ID) {
    // 1. Отправка обычного личного сообщения (ЛС)
    try {
      await member.send({
        content: `## ❝ 𝐺𝑟𝑒𝑒𝑡𝑖𝑛𝑔𝑠 *<@${member.id}>* ❞\n𝐷𝑜𝑛'𝑡 𝑓𝑜𝑟𝑔𝑒𝑡 𝑡𝑜 𝑓𝑖𝑙𝑙 𝑜𝑢𝑡 𝑜𝑢𝑟 __[𝐐𝐔𝐄𝐒𝐓𝐈𝐎𝐍𝐍𝐀𝐈𝐑𝐄](https://discord.com/channels/1326614324067700746/1326864595972788266/1540928636000014378)__ 𝑡𝑜 𝑔𝑒𝑡 𝑎𝑐𝑐𝑒𝑠𝑠 𝑡𝑜 𝑡ℎ𝑒 𝑠𝑒𝑟𝑣𝑒𝑟`
      });
      console.log(`✉️ Приветственное ЛС отправлено пользователю ${member.user.tag}`);
    } catch (err) {
      console.warn(`⚠️ Не удалось отправить ЛС пользователю ${member.user.tag} (возможно, ЛС закрыты):`, err.message);
    }

    // 2. Отправка приветствия в канал 1326614324755693612 в формате Components V2
    try {
      const welcomeChannel =
        member.guild.channels.cache.get(WELCOME_CHANNEL_ID) ||
        (await member.guild.channels.fetch(WELCOME_CHANNEL_ID));

      if (welcomeChannel && welcomeChannel.isTextBased()) {
        await welcomeChannel.send({
          flags: 32768,
          allowedMentions: {
            users: [member.id],
            roles: [],
            repliedUser: false
          },
          components: [
            {
              type: 17,
              accent_color: 14628924,
              components: [
                {
                  type: 10,
                  content: `## <:arrow_right:1588063953089470474> ❝ 𝐺𝑟𝑒𝑒𝑡𝑖𝑛𝑔𝑠 *<@${member.id}>* ❞\n- 𝑈𝑠𝑒 𝑐𝑜𝑚𝑚𝑎𝑛𝑑 \`/bump\` 𝑏𝑦 *<@235148962103951360>* 𝑎𝑛𝑑 *<@1222548162741538938>* 𝑡𝑜 𝑔𝑒𝑡 𝑎 *<@&1539357198004650005>* 𝑟𝑜𝑙𝑒 𝑡ℎ𝑎𝑡 𝑝𝑢𝑡𝑠 𝑦𝑜𝑢 𝑎𝑏𝑜𝑣𝑒 𝑜𝑡ℎ𝑒𝑟𝑠 𝑎𝑛𝑑 𝑔𝑖𝑣𝑒𝑠 𝑦𝑜𝑢 𝑎𝑐𝑐𝑒𝑠𝑠 𝑡𝑜 🔒︎𝐃𝐄𝐕𝐋𝐎𝐆 𝑓𝑜𝑟 𝑎 𝑙𝑖𝑚𝑖𝑡𝑒𝑑 𝑡𝑖𝑚𝑒, 𝑜𝑟 𝑗𝑢𝑠𝑡 𝑡𝑜 𝑠𝑢𝑝𝑝𝑜𝑟𝑡 𝑜𝑢𝑟 𝑠𝑒𝑟𝑣𝑒𝑟`
                }
              ]
            }
          ]
        });
        console.log(`👋 Приветствие (Components V2) в канале отправлено для ${member.user.tag}`);
      }
    } catch (err) {
      console.error("❌ Ошибка отправки приветствия в канал:", err.message);
    }
  }

  // --- Б. Role Persist: Проверка и выдача роли из Google Таблицы ---
  if (!GOOGLE_SHEET_ID) return;

  try {
    const sheet = await getSheet();
    await sheet.loadCells({
      startRowIndex: 0,
      endRowIndex: sheet.rowCount,
      startColumnIndex: 0,
      endColumnIndex: 2
    });

    for (let r = 1; r < sheet.rowCount; r++) {
      const existingUserId = cleanId(sheet.getCell(r, 0).value);
      if (existingUserId === member.id) {
        const savedRoleId = cleanId(sheet.getCell(r, 1).value);
        if (savedRoleId && TRACKED_ROLES.includes(savedRoleId)) {
          await member.roles.add(savedRoleId);
          console.log(`✅ Возвращена роль ${savedRoleId} пользователю ${member.user.tag}`);
        } else if (savedRoleId) {
          console.warn(`⚠️ В таблице найден некорректный ID роли (${savedRoleId}) для ${member.user.tag}`);
        }
        break;
      }
    }
  } catch (err) {
    console.error("❌ Ошибка проверки/выдачи роли при входе:", err.message);
  }
});

// =========================================================================
// 3. ВЫХОД С СЕРВЕРА: ПРОЩАЛЬНОЕ СООБЩЕНИЕ В КАНАЛ (V2)
// =========================================================================
client.on("guildMemberRemove", async (member) => {
  if (member.user?.bot) return;
  if (member.guild.id !== TARGET_GUILD_ID) return;

  try {
    const welcomeChannel =
      member.guild.channels.cache.get(WELCOME_CHANNEL_ID) ||
      (await member.guild.channels.fetch(WELCOME_CHANNEL_ID));

    if (welcomeChannel && welcomeChannel.isTextBased()) {
      const username = member.user?.username || "Unknown";
      const memberCount = member.guild.memberCount;

      await welcomeChannel.send({
        flags: 32768,
        allowedMentions: {
          parse: []
        },
        components: [
          {
            type: 17,
            accent_color: 6021704,
            components: [
              {
                type: 10,
                content: `## <:arrow_left:1588063939143540868> ❝ 𝐹𝑎𝑟𝑒𝑤𝑒𝑙𝑙 *<@${member.id}>* 𝑊𝑒'𝑙𝑙 𝑚𝑖𝑠𝑠 𝑦𝑜𝑢. ❞\n-# __*${memberCount}*__ 𝑎𝑟𝑒 𝑠𝑡𝑢𝑑𝑦𝑖𝑛𝑔 𝑛𝑜𝑤`
              }
            ]
          }
        ]
      });
      console.log(`🚪 Прощальное сообщение (Components V2) отправлено для ${username}`);
    }
  } catch (err) {
    console.error("❌ Ошибка отправки прощального сообщения:", err.message);
  }
});

// =========================================================================
// 4. ПРЕДМОДЕРАЦИЯ МЕДИА: ПЕРЕСЫЛКА В АРХИВНУЮ ВЕТКУ + MAKE
// =========================================================================
client.on("messageCreate", async (message) => {
  if (message.author?.bot || message.webhookId || message.system) return;

  const threadConfig =
    WATCHED_FORUM_THREADS[message.channelId] ||
    (message.channel?.parentId ? WATCHED_FORUM_THREADS[message.channel.parentId] : null);

  if (!threadConfig) return;

  const forwarded = message.messageSnapshots?.first();
  const targetAttachments = forwarded ? forwarded.attachments : message.attachments;
  const targetEmbeds = forwarded ? forwarded.embeds : message.embeds;
  const targetContent = forwarded ? forwarded.content : message.content;

  const filesToForward = targetAttachments
    ? [...targetAttachments.values()].map((a) => ({
        attachment: a.url,
        name: a.name || "media"
      }))
    : [];

  const embedMediaUrls = targetEmbeds
    ? targetEmbeds
        .map((e) => e.video?.url || e.image?.url || e.thumbnail?.url)
        .filter(Boolean)
    : [];

  const allMediaUrls = [
    ...new Set([...filesToForward.map((f) => f.attachment), ...embedMediaUrls])
  ];

  if (allMediaUrls.length === 0) {
    try {
      await message.delete();
      const warn = await message.channel.send({
        content: `⚠️ <@${message.author.id}>, chat is only for media​ !`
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
      console.error(`❌ Архивная ветка ${ARCHIVE_CHANNEL_ID} не найдена`);
      return;
    }

    if (archiveChannel.isThread() && archiveChannel.archived) {
      await archiveChannel.setArchived(false).catch(() => {});
    }

    const extraLinks = filesToForward.length === 0 ? embedMediaUrls.join("\n") : "";
    const archiveText = [targetContent, extraLinks].filter(Boolean).join("\n").trim();

    const archivedMsg = await archiveChannel.send({
      content: archiveText || undefined,
      files: filesToForward
    });

    await message.delete().catch((err) => {
      console.error("Не удалось удалить оригинал поста:", err.message);
    });

    const notice = await message.channel.send({
      content: `⏳ <@${message.author.id}>, your request for post has been accepted and is under review by the moderators !`
    });
    setTimeout(() => notice.delete().catch(() => {}), 10000);

    const payload = {
      event_type: "new_post",
      category: threadConfig.category,
      archive_channel_id: ARCHIVE_CHANNEL_ID,
      archive_parent_channel_id: archiveChannel.parentId || null,
      archive_message_id: archivedMsg.id,
      thread_id: message.channelId,
      parent_forum_id: message.channel?.parentId || null,
      thread_name: message.channel?.name || "",
      original_message_id: message.id,
      content: targetContent || "",
      author_id: message.author.id,
      author_username: message.author.username,
      attachments: archivedMsg.attachments.map((a) => a.url),
      media_count: allMediaUrls.length,
      created_at: message.createdAt.toISOString()
    };

    await fetch(MAKE_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });

    console.log(
      `📤 Пост [${threadConfig.category}] переслан в архивную ветку (ID: ${archivedMsg.id}) и отправлен в Make`
    );
  } catch (err) {
    console.error("❌ Ошибка при пересылке в архивную ветку или отправке в Make:", err.message);
  }
});

// =========================================================================
// 5. НАЖАТИЯ КНОПОК И ВЫБОР В МЕНЮ -> ОТПРАВКА В MAKE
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
      username: interaction.user.username,
      channel_id: interaction.channelId,
      message_id: interaction.message.id,
      guild_id: interaction.guildId
    };

    await fetch(MAKE_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });

    console.log(`🔘 Взаимодействие [${interaction.customId}] отправлено в Make`);
  } catch (err) {
    console.error("❌ Ошибка обработки interactionCreate:", err.message);
  }
});

client.login(BOT_TOKEN);
