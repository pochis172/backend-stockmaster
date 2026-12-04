import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { parsePositiveInteger } from '../common/rate-limit.config';
import { AuthService } from './auth.service';
import { CrearRegistroDto } from './dto/crear-registro.dto';
import { LoginDto } from './dto/login.dto';

@ApiTags('Autenticación')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Registrar una cuenta nueva con el rol CONSULTOR',
  })
  async register(@Body() dto: CrearRegistroDto) {
    return this.authService.register(dto);
  }

  @Post('login')
  @Throttle({
    default: {
      limit: () =>
        parsePositiveInteger(
          process.env.LOGIN_RATE_LIMIT,
          'LOGIN_RATE_LIMIT',
          5,
        ),
      ttl: () =>
        parsePositiveInteger(
          process.env.LOGIN_RATE_TTL_MS,
          'LOGIN_RATE_TTL_MS',
          60_000,
        ),
    },
  })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Iniciar sesión y obtener un token JWT' })
  async login(@Body() loginDto: LoginDto) {
    return this.authService.login(loginDto.correo, loginDto.password);
  }
}
