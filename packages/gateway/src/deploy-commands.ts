import { REST, Routes } from 'discord.js'
import { pingCommand } from './commands/ping'
import { loadDiscordConfig } from './config'
import { createGatewayLogger } from './logger'

const logger = createGatewayLogger()

try {
  // Registering a command needs only the token, the application ID and the guild, so this doesn't
  // require DISCORD_CATEGORY_ID, RECIPIENT_USER_ID or API_TOKEN.
  const config = loadDiscordConfig()
  const rest = new REST({ version: '10' }).setToken(config.token)
  const route = config.guildId
    ? Routes.applicationGuildCommands(config.applicationId, config.guildId)
    : Routes.applicationCommands(config.applicationId)
  const attributes = {
    'discord.command': pingCommand.data.name,
    'discord.command.scope': config.guildId ? 'guild' : 'global',
  }

  logger.info('Registering command.', attributes)
  await rest.put(route, { body: [pingCommand.data.toJSON()] })
  logger.info('Command registered.', attributes)
} catch (error) {
  logger.error('Command registration failed.', { error })
  process.exitCode = 1
} finally {
  await logger.shutdown()
}
