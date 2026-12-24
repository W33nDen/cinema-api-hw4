import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { createHash, randomBytes } from 'node:crypto';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { EnvironmentVariables } from '../config/environment-variables';
import { UserEntity } from '../users/entities/user.entity';
import { AuthUser } from './types/auth-user';
import { RefreshTokenEntity } from './entities/refresh-token.entity';
import { RegisterDto } from '../users/dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { AuthUserResponseDto, TokenResponseDto } from './dto/auth-response.dto';
const hashToken = (token: string) =>
  createHash('sha256').update(token).digest('hex');
@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(UserEntity)
    private readonly users: Repository<UserEntity>,
    @InjectRepository(RefreshTokenEntity)
    private readonly refreshTokens: Repository<RefreshTokenEntity>,
    private readonly dataSource: DataSource,
    private readonly jwt: JwtService,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}
  async register(dto: RegisterDto): Promise<AuthUserResponseDto> {
    const email = dto.email.trim().toLowerCase();
    try {
      const user = await this.users.save(
        this.users.create({
          email,
          passwordHash: await bcrypt.hash(dto.password, 12),
          role: 'user',
        }),
      );
      return new AuthUserResponseDto(user);
    } catch (error: unknown) {
      if ((error as { code?: string }).code === '23505')
        throw new ConflictException('Email already registered');
      throw error;
    }
  }
  async login(dto: LoginDto): Promise<TokenResponseDto> {
    const user = await this.users
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.email = :email', { email: dto.email.trim().toLowerCase() })
      .getOne();
    if (!user || !(await bcrypt.compare(dto.password, user.passwordHash)))
      throw new UnauthorizedException('Invalid credentials');
    return this.issueTokens({ id: user.id, role: user.role });
  }
  async me(id: string): Promise<AuthUserResponseDto> {
    const user = await this.users.findOneBy({ id });
    if (!user) throw new UnauthorizedException();
    return new AuthUserResponseDto(user);
  }
  async refresh(rawToken: string): Promise<TokenResponseDto> {
    const replacement = randomBytes(48).toString('base64url');
    return this.dataSource.transaction(async (manager) => {
      const result = await manager
        .getRepository(RefreshTokenEntity)
        .createQueryBuilder()
        .delete()
        .where('token_hash = :hash AND expires_at > now()', {
          hash: hashToken(rawToken),
        })
        .returning('user_id')
        .execute();
      const row = (result.raw as Array<{ user_id?: string }>)[0];
      if (!row?.user_id) throw new UnauthorizedException();
      const user = await manager
        .getRepository(UserEntity)
        .findOneBy({ id: row.user_id });
      if (!user) throw new UnauthorizedException();
      const expiresAt = new Date(
        Date.now() +
          this.config.get('REFRESH_TOKEN_TTL_DAYS', { infer: true }) * 86400000,
      );
      await manager.getRepository(RefreshTokenEntity).insert({
        userId: user.id,
        tokenHash: hashToken(replacement),
        expiresAt,
      });
      return new TokenResponseDto(
        this.accessToken({ id: user.id, role: user.role }),
        replacement,
      );
    });
  }
  async logout(user: AuthUser, rawToken: string) {
    const result = await this.refreshTokens
      .createQueryBuilder()
      .delete()
      .where('token_hash = :hash AND user_id = :userId', {
        hash: hashToken(rawToken),
        userId: user.id,
      })
      .execute();
    if (!result.affected) throw new NotFoundException();
  }
  private accessToken(user: AuthUser): string {
    return this.jwt.sign({ sub: user.id, role: user.role, typ: 'access' });
  }
  private async issueTokens(user: AuthUser): Promise<TokenResponseDto> {
    const raw = randomBytes(48).toString('base64url');
    await this.refreshTokens.insert({
      userId: user.id,
      tokenHash: hashToken(raw),
      expiresAt: new Date(
        Date.now() +
          this.config.get('REFRESH_TOKEN_TTL_DAYS', { infer: true }) * 86400000,
      ),
    });
    return new TokenResponseDto(this.accessToken(user), raw);
  }
}
