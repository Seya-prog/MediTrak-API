import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString, MinLength } from 'class-validator';

export class LoginDto {
  @ApiProperty({ example: 'patient1@meditrack.local' })
  @IsEmail()
  email!: string;

  @ApiProperty({ example: 'Patient123!' })
  @IsString()
  @MinLength(1)
  password!: string;
}
