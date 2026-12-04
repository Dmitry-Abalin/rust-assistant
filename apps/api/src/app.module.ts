import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuthGuard } from './common/auth.guard.js';
import { CryptoService } from './common/crypto.service.js';
import { InfraModule } from './infra/infra.module.js';
import { AlertsController } from './modules/alerts/alerts.controller.js';
import { AuthController } from './modules/auth/auth.controller.js';
import { AuthService } from './modules/auth/auth.service.js';
import { AutomationController } from './modules/automation/automation.controller.js';
import { AutomationService } from './modules/automation/automation.service.js';
import { ClansController } from './modules/clans/clans.controller.js';
import { ClansService } from './modules/clans/clans.service.js';
import { HealthController } from './modules/health/health.controller.js';
import { OsintController } from './modules/osint/osint.controller.js';
import { OsintService } from './modules/osint/osint.service.js';
import { RustplusController } from './modules/rustplus/rustplus.controller.js';
import { SubscriptionsController } from './modules/subscriptions/subscriptions.controller.js';
import { SubscriptionsService } from './modules/subscriptions/subscriptions.service.js';
import { SyncGatewayService } from './modules/sync/sync-gateway.service.js';
import { ToolsController } from './modules/tools/tools.controller.js';
import { ToolsService } from './modules/tools/tools.service.js';

@Module({
  imports: [
    InfraModule,
    ThrottlerModule.forRoot({
      throttlers: [{ ttl: 60_000, limit: 60 }],
    }),
  ],
  controllers: [HealthController, AuthController, OsintController, ClansController, RustplusController, AlertsController, ToolsController, SubscriptionsController, AutomationController],
  providers: [AuthGuard, CryptoService, AuthService, OsintService, ClansService, SyncGatewayService, ToolsService, SubscriptionsService, AutomationService],
})
export class AppModule {}
