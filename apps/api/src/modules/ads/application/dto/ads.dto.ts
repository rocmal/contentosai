import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { AD_GOALS, AdGoal } from '../../domain/ad-goal';
import {
  LEAD_FORM_LOCALES,
  LeadFormLocale,
  LeadQuestionType,
  STANDARD_QUESTION_TYPES,
} from '../../domain/lead-form';
import { META_AD_ACCOUNT_ID, META_OBJECT_ID } from '../../domain/meta-ids';
import { AUDIENCE_AGE, CITY_RADIUS_KM, LOCATION_TYPES, LocationType } from '../../domain/targeting';
import { INSIGHT_PERIODS, InsightPeriod, MAX_AD_VARIANTS } from '../services/ad-campaigns.service';

/** A typo guard, not a spending limit: Facebook's own account spending limit is the real one. */
export const MAX_DAILY_BUDGET = 10_000_000;

const HTTPS_URL = { protocols: ['https'], require_protocol: true };

export class AdsSettingsDto {
  @ApiProperty({ example: 'act_1234567890' })
  @Matches(META_AD_ACCOUNT_ID, { message: 'adAccountId must look like act_123...' })
  adAccountId!: string;

  @ApiProperty({ example: '1234567890' })
  @Matches(META_OBJECT_ID, { message: 'pageId must be a Facebook Page id' })
  pageId!: string;

  @ApiPropertyOptional({ description: 'Meta pixel for website ads' })
  @IsOptional()
  @Matches(META_OBJECT_ID, { message: 'pixelId must be a pixel id' })
  pixelId?: string;

  @ApiPropertyOptional({
    description: 'Business WhatsApp number with country code',
    example: '+919876543210',
  })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  whatsappNumber?: string;
}

export class SearchQueryDto {
  @ApiProperty({ example: 'Amritsar' })
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  q!: string;
}

export class PrepareMediaDto {
  @ApiProperty({ description: 'Gallery item (picture or video)' })
  @IsUUID()
  mediaAssetId!: string;
}

export class MediaTokenDto {
  @ApiProperty()
  @IsString()
  @MaxLength(2000)
  mediaToken!: string;
}

export class CampaignListQueryDto {
  @ApiPropertyOptional({ enum: INSIGHT_PERIODS, default: 'last_7d' })
  @IsOptional()
  @IsIn(INSIGHT_PERIODS)
  period: InsightPeriod = 'last_7d';
}

export class AudienceLocationDto {
  @ApiProperty({ description: "Meta's key from the location search", example: '1001234' })
  @Matches(/^[A-Za-z0-9_-]{1,40}$/)
  key!: string;

  @ApiProperty({ enum: LOCATION_TYPES })
  @IsIn(LOCATION_TYPES)
  type!: LocationType;

  @ApiProperty({ example: 'Amritsar' })
  @IsString()
  @MaxLength(120)
  name!: string;

  @ApiPropertyOptional({ minimum: CITY_RADIUS_KM.min, maximum: CITY_RADIUS_KM.max })
  @IsOptional()
  @IsInt()
  @Min(CITY_RADIUS_KM.min)
  @Max(CITY_RADIUS_KM.max)
  radiusKm?: number;
}

export class AudienceInterestDto {
  @ApiProperty()
  @Matches(META_OBJECT_ID)
  id!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(120)
  name!: string;
}

export class AudienceDto {
  @ApiProperty({ type: [AudienceLocationDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => AudienceLocationDto)
  locations!: AudienceLocationDto[];

  @ApiProperty({ minimum: AUDIENCE_AGE.min, maximum: AUDIENCE_AGE.max, example: 25 })
  @IsInt()
  @Min(AUDIENCE_AGE.min)
  @Max(AUDIENCE_AGE.max)
  ageMin!: number;

  @ApiProperty({ minimum: AUDIENCE_AGE.min, maximum: AUDIENCE_AGE.max, example: 55 })
  @IsInt()
  @Min(AUDIENCE_AGE.min)
  @Max(AUDIENCE_AGE.max)
  ageMax!: number;

  @ApiProperty({ type: [AudienceInterestDto] })
  @IsArray()
  @ArrayMaxSize(25)
  @ValidateNested({ each: true })
  @Type(() => AudienceInterestDto)
  interests!: AudienceInterestDto[];

  @ApiProperty({ description: 'Advantage+ audience: Meta may reach beyond the ages and interests' })
  @IsBoolean()
  advantageAudience!: boolean;
}

export class AdVariantDto {
  @ApiProperty({ description: 'From POST /ads/media' })
  @IsString()
  @MaxLength(2000)
  mediaToken!: string;

  @ApiProperty({ description: 'The text above the picture' })
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  primaryText!: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  headline!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  description?: string;
}

export class CreateCampaignDto {
  @ApiProperty({ example: 'Distributor leads - Punjab' })
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  name!: string;

  @ApiProperty({ enum: AD_GOALS })
  @IsIn(AD_GOALS)
  goal!: AdGoal;

  @ApiProperty({ description: "Per day, in the ad account's currency", example: 1000 })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  @Max(MAX_DAILY_BUDGET)
  dailyBudget!: number;

  @ApiProperty({ type: AudienceDto })
  @ValidateNested()
  @Type(() => AudienceDto)
  audience!: AudienceDto;

  @ApiPropertyOptional({ example: 'GET_QUOTE' })
  @IsOptional()
  @Matches(/^[A-Z_]{2,40}$/)
  callToAction?: string;

  @ApiPropertyOptional({ description: 'Instant Form ads' })
  @IsOptional()
  @Matches(META_OBJECT_ID)
  leadFormId?: string;

  @ApiPropertyOptional({ description: 'Website ads' })
  @IsOptional()
  @IsUrl(HTTPS_URL)
  @MaxLength(1000)
  websiteUrl?: string;

  @ApiPropertyOptional({ description: "WhatsApp ads: the business's first message" })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  whatsappGreeting?: string;

  @ApiPropertyOptional({ description: "WhatsApp ads: what the customer's message starts as" })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  whatsappPrefill?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsISO8601()
  startTime?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsISO8601()
  endTime?: string;

  @ApiProperty({ type: [AdVariantDto], minItems: 1, maxItems: MAX_AD_VARIANTS })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_AD_VARIANTS)
  @ValidateNested({ each: true })
  @Type(() => AdVariantDto)
  ads!: AdVariantDto[];
}

export class DailyBudgetDto {
  @ApiProperty({ example: 1000 })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  @Max(MAX_DAILY_BUDGET)
  dailyBudget!: number;
}

export class LeadQuestionDto {
  @ApiProperty({ enum: [...STANDARD_QUESTION_TYPES, 'CUSTOM'] })
  @IsIn([...STANDARD_QUESTION_TYPES, 'CUSTOM'])
  type!: LeadQuestionType;

  @ApiPropertyOptional({ description: 'Custom questions: the wording' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  label?: string;

  @ApiPropertyOptional({ description: 'Custom questions: answers to pick from' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(80, { each: true })
  options?: string[];
}

export class CreateLeadFormDto {
  @ApiProperty({ example: 'Distributor enquiry - Dec 2026' })
  @IsString()
  @MinLength(3)
  @MaxLength(100)
  name!: string;

  @ApiProperty({ type: [LeadQuestionDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(15)
  @ValidateNested({ each: true })
  @Type(() => LeadQuestionDto)
  questions!: LeadQuestionDto[];

  @ApiProperty()
  @IsUrl(HTTPS_URL)
  @MaxLength(1000)
  privacyPolicyUrl!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(70)
  privacyPolicyText?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(60)
  headline?: string;

  @ApiProperty({ example: 'Thank you!' })
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  thankYouTitle!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(400)
  thankYouBody?: string;

  @ApiProperty({ enum: ['website', 'call'] })
  @IsIn(['website', 'call'])
  thankYouButton!: 'website' | 'call';

  @ApiPropertyOptional()
  @IsOptional()
  @IsUrl(HTTPS_URL)
  @MaxLength(1000)
  thankYouWebsiteUrl?: string;

  @ApiPropertyOptional({ example: '+919876543210' })
  @IsOptional()
  @Matches(/^\+?\d{8,15}$/, { message: 'thankYouPhone must be digits with the country code' })
  thankYouPhone?: string;

  @ApiProperty({ description: "Meta's Higher intent form (a review step before sending)" })
  @IsBoolean()
  higherIntent!: boolean;

  @ApiProperty({ enum: LEAD_FORM_LOCALES })
  @IsIn(LEAD_FORM_LOCALES)
  locale!: LeadFormLocale;
}

export class LeadsQueryDto {
  @ApiPropertyOptional({ description: 'Cursor from the previous page' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  after?: string;
}
