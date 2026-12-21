'use strict';

const { baseColumns } = require('./_helpers/base-columns');
const { referenceCharsetCollate } = require('./_helpers/reference-collation');

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    // A Facebook/Instagram ad campaign made from the Ads page. Meta holds the campaign (status, spend, results are
    // read from Meta); this row records which workspace made it, from which Gallery items, and when it was started.
    await queryInterface.createTable(
      'ad_campaigns',
      {
        ...baseColumns(),
        organizationId: {
          type: Sequelize.UUID,
          allowNull: false,
          references: { model: 'organizations', key: 'id' },
          onDelete: 'CASCADE',
          onUpdate: 'CASCADE',
        },
        workspaceId: {
          type: Sequelize.UUID,
          allowNull: false,
          references: { model: 'workspaces', key: 'id' },
          onDelete: 'CASCADE',
          onUpdate: 'CASCADE',
        },
        adAccountId: { type: Sequelize.STRING(40), allowNull: false },
        metaCampaignId: { type: Sequelize.STRING(40), allowNull: false },
        metaAdSetId: { type: Sequelize.STRING(40), allowNull: false },
        metaAdIds: { type: Sequelize.JSON, allowNull: false },
        name: { type: Sequelize.STRING(255), allowNull: false },
        goal: { type: Sequelize.ENUM('instant_form', 'whatsapp', 'website'), allowNull: false },
        // In the currency's smallest unit (paise for INR), as Meta takes it.
        dailyBudgetMinor: { type: Sequelize.BIGINT, allowNull: false },
        currency: { type: Sequelize.STRING(3), allowNull: false },
        leadFormId: { type: Sequelize.STRING(40), allowNull: true },
        websiteUrl: { type: Sequelize.STRING(2048), allowNull: true },
        mediaAssetIds: { type: Sequelize.JSON, allowNull: false },
        startedAt: { type: Sequelize.DATE, allowNull: true },
      },
      await referenceCharsetCollate(queryInterface),
    );

    await queryInterface.addIndex('ad_campaigns', ['workspaceId', 'adAccountId']);
    await queryInterface.addIndex('ad_campaigns', ['metaCampaignId']);
    await queryInterface.addIndex('ad_campaigns', ['deletedAt']);
  },

  async down(queryInterface) {
    await queryInterface.dropTable('ad_campaigns');
  },
};
