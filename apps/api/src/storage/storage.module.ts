import { Global, Module } from '@nestjs/common';
import { StorageController } from './storage.controller';
import { StorageService } from './storage.service';
import { LocalStorageProvider } from './providers/local-storage.provider';

@Global()
@Module({
  controllers: [StorageController],
  providers: [LocalStorageProvider, StorageService],
  exports: [StorageService, LocalStorageProvider],
})
export class StorageModule {}
