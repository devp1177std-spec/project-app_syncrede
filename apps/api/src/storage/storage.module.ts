import { Global, Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { StorageController } from './storage.controller';
import { StorageService } from './storage.service';
import { LocalStorageProvider } from './providers/local-storage.provider';

@Global()
@Module({
  imports: [AuthModule],
  controllers: [StorageController],
  providers: [LocalStorageProvider, StorageService],
  exports: [StorageService, LocalStorageProvider],
})
export class StorageModule {}
