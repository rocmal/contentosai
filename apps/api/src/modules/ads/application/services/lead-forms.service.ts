import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { AuthenticatedUser } from '@common/interfaces/jwt-payload.interface';
import { AuditLogService } from '@modules/audit/application/services/audit-log.service';
import { buildLeadFormPayload, LeadFormInput, leadFormProblem } from '../../domain/lead-form';
import { isMetaObjectId } from '../../domain/meta-ids';
import {
  MetaLeadForm,
  MetaMarketingApiClient,
} from '../../infrastructure/meta-marketing-api.client';
import { adsHttpError } from '../ads-errors';
import { AdsConnection, AdsConnectionService } from './ads-connection.service';

export interface LeadFormSummary {
  id: string;
  name: string;
  /** ACTIVE, ARCHIVED, ... as Meta says. */
  status: string;
  leadsCount: number | null;
  createdTime: string | null;
}

export interface LeadRow {
  id: string;
  createdTime: string;
  adId: string | null;
  /** Question -> answer, in the order Meta gives them (e.g. full_name, phone_number, city, custom keys). */
  answers: { question: string; answer: string }[];
}

/**
 * The Page's Instant Forms and the leads they collect. Leads are read from Facebook each time and never stored by
 * Lumora (Privacy Policy); the Ads page can download them as a CSV.
 */
@Injectable()
export class LeadFormsService {
  constructor(
    private readonly connections: AdsConnectionService,
    private readonly metaApi: MetaMarketingApiClient,
    private readonly auditLogService: AuditLogService,
  ) {}

  private async pageToken(connection: AdsConnection): Promise<string> {
    return this.metaApi.pageToken(connection.token, connection.settings.pageId);
  }

  private static summary(form: MetaLeadForm): LeadFormSummary {
    return {
      id: form.id,
      name: form.name,
      status: form.status ?? 'ACTIVE',
      leadsCount: form.leads_count ?? null,
      createdTime: form.created_time ?? null,
    };
  }

  async list(user: AuthenticatedUser): Promise<LeadFormSummary[]> {
    const connection = await this.connections.requireConnection(user);
    try {
      const forms = await this.metaApi.leadForms(
        await this.pageToken(connection),
        connection.settings.pageId,
      );
      return forms.map((form) => LeadFormsService.summary(form));
    } catch (error) {
      throw adsHttpError(error, 'list the lead forms of your Page');
    }
  }

  /** The form, checked to belong to the connected Page (404 otherwise). */
  async findOnPage(connection: AdsConnection, formId: string): Promise<LeadFormSummary> {
    if (!isMetaObjectId(formId)) throw new NotFoundException('Lead form not found.');
    let forms: MetaLeadForm[];
    try {
      forms = await this.metaApi.leadForms(
        await this.pageToken(connection),
        connection.settings.pageId,
      );
    } catch (error) {
      throw adsHttpError(error, 'open the lead form');
    }
    const form = forms.find((candidate) => candidate.id === formId);
    if (!form) throw new NotFoundException('Lead form not found on your connected Page.');
    return LeadFormsService.summary(form);
  }

  async create(user: AuthenticatedUser, input: LeadFormInput): Promise<LeadFormSummary> {
    const connection = await this.connections.requireConnection(user);
    const problem = leadFormProblem(input);
    if (problem) throw new BadRequestException(problem);

    let formId: string;
    try {
      const pageToken = await this.pageToken(connection);
      const answer = await this.metaApi.post<{ id?: string }>(
        `${connection.settings.pageId}/leadgen_forms`,
        pageToken,
        buildLeadFormPayload(input),
      );
      if (!answer.id) throw new Error('No form id in the answer');
      formId = answer.id;
    } catch (error) {
      throw adsHttpError(error, 'create the lead form');
    }

    await this.auditLogService.record({
      organizationId: connection.organizationId,
      userId: user.id,
      action: 'ads.lead_form.created',
      entityType: 'meta_lead_form',
      entityId: null,
      changes: { formId, name: input.name, pageId: connection.settings.pageId },
    });
    return {
      id: formId,
      name: input.name,
      status: 'ACTIVE',
      leadsCount: 0,
      createdTime: new Date().toISOString(),
    };
  }

  /** One page of leads, newest first (Meta's order), 50 at a time. */
  async leads(
    user: AuthenticatedUser,
    formId: string,
    after?: string,
  ): Promise<{ form: LeadFormSummary; leads: LeadRow[]; nextCursor: string | null }> {
    const connection = await this.connections.requireConnection(user);
    const form = await this.findOnPage(connection, formId);
    try {
      const page = await this.metaApi.leads(await this.pageToken(connection), form.id, after);
      return {
        form,
        leads: page.data.map((lead) => ({
          id: lead.id,
          createdTime: lead.created_time,
          adId: lead.ad_id ?? null,
          answers: (lead.field_data ?? []).map((field) => ({
            question: field.name,
            answer: field.values.join(', '),
          })),
        })),
        nextCursor: page.paging?.next ? (page.paging.cursors?.after ?? null) : null,
      };
    } catch (error) {
      throw adsHttpError(error, 'read the leads');
    }
  }
}
