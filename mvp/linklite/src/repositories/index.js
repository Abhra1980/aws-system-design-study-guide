// Picks the storage backend from config.storage: memory | file | dynamodb.
import { MemoryRepository } from './memoryRepository.js';
import { FileRepository } from './fileRepository.js';

export async function createRepository(config) {
  switch (config.storage) {
    case 'memory':
      return new MemoryRepository();
    case 'file':
      return FileRepository.open(config.dataDir);
    case 'dynamodb': {
      // Imported lazily so local mode never needs the AWS SDK.
      const { DynamoRepository } = await import('./dynamoRepository.js');
      return DynamoRepository.create({ tables: config.tables, region: config.awsRegion });
    }
    default:
      throw new Error(`Unknown storage "${config.storage}"`);
  }
}
