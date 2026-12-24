import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuthUserResponseDto } from '../auth/dto/auth-response.dto';
import { UserEntity } from './entities/user.entity';
@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(UserEntity)
    private readonly users: Repository<UserEntity>,
  ) {}
  async me(id: string): Promise<AuthUserResponseDto> {
    const user = await this.users.findOneByOrFail({ id });
    return new AuthUserResponseDto(user);
  }
}
