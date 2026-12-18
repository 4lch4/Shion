import type { Logger } from '@4lch4/logger'
import { Client, Events, GatewayIntentBits } from 'discord.js'
import { pingCommand } from './commands/ping'

export interface GatewayStatus {
  isReady(): boolean
  tag(): string | null
  uptimeMs(): number
}

export function createDiscordClient(logger: Logger): Client {
  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.DirectMessages],
  })

  client.once(Events.ClientReady, readyClient => {
    logger.info('Discord connection ready.', { 'discord.user': readyClient.user.tag })
  })

  // discord.js reconnects by itself, so a lost connection is a warning until it stays lost.
  client.on(Events.ShardDisconnect, (closeEvent, shardId) => {
    logger.warn('Discord connection lost.', {
      'discord.shard.id': shardId,
      'discord.shard.status': 'disconnected',
      'discord.close_code': closeEvent.code,
    })
  })

  client.on(Events.ShardReconnecting, shardId => {
    logger.warn('Discord connection lost.', {
      'discord.shard.id': shardId,
      'discord.shard.status': 'reconnecting',
    })
  })

  client.on(Events.ShardResume, (shardId, replayedEvents) => {
    logger.info('Discord connection resumed.', {
      'discord.shard.id': shardId,
      'discord.replayed_events': replayedEvents,
    })
  })

  client.on(Events.Error, error => {
    logger.error('Discord client error.', { error })
  })

  client.on(Events.InteractionCreate, async interaction => {
    if (!interaction.isChatInputCommand()) {
      return
    }

    if (interaction.commandName === pingCommand.data.name) {
      await pingCommand.execute(interaction)
    }
  })

  return client
}

export function toGatewayStatus(client: Client): GatewayStatus {
  return {
    isReady: () => client.isReady(),
    tag: () => client.user?.tag ?? null,
    uptimeMs: () => client.uptime ?? 0,
  }
}
