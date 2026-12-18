import { once } from 'node:events'
import { Events, REST } from 'discord.js'
import pkg from '../package.json'
import { buildApi } from './api'
import { createDiscordClient, toGatewayStatus } from './bot'
import { createDiscordCategoryView } from './category'
import { loadConfig } from './config'
import { createDeliverer } from './delivery'
import { createGatewayLogger } from './logger'
import { checkStartup } from './startup'

const logger = createGatewayLogger()

async function main(): Promise<void> {
  const config = loadConfig()
  const rest = new REST({ version: '10' }).setToken(config.token)

  // Before login: a failed check exits with nothing listening, so deploy-app rolls back.
  await checkStartup({
    rest,
    categoryId: config.categoryId,
    recipientId: config.recipientId,
  })

  const client = createDiscordClient(logger)

  await client.login(config.token)

  if (!client.isReady()) {
    await once(client, Events.ClientReady)
  }

  const category = createDiscordCategoryView(client, config.categoryId)

  for (const warning of category.warnings()) {
    logger.warn('Category needs attention.', {
      'category.id': config.categoryId,
      'category.warning': warning,
    })
  }

  const api = buildApi({
    deliver: createDeliverer({
      category,
      directory: { fetchRecipient: async id => await client.users.fetch(id) },
      recipientId: config.recipientId,
      logger,
    }),
    gateway: toGatewayStatus(client),
    category,
    apiToken: config.apiToken,
    logger,
  })

  api.listen({ hostname: config.apiHost, port: config.apiPort })
  logger.info('API listening.', {
    'server.address': config.apiHost,
    'server.port': config.apiPort,
  })
  logger.info('Gateway started.', {
    'service.version': pkg.version,
    'category.id': config.categoryId,
    'category.topic_channels': category.topicChannels(),
  })

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
      logger.info('Shutting down.', { 'process.signal': signal })

      void api.stop(true).then(async () => {
        client.destroy()
        await logger.shutdown()
        process.exit(0)
      })
    })
  }
}

try {
  await main()
} catch (error) {
  logger.error('Gateway failed to start.', { error })
  // Sends the error before the process exits; without POSTHOG_API_KEY it returns at once.
  await logger.shutdown()
  process.exitCode = 1
}
