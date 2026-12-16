export default {
  name: "20261216_add_typography_settings",
  async run(runner) {
    const query = `
      INSERT OR IGNORE INTO user_setting (key, defaultValue, valueType) VALUES
        ('appFontFamily', '', '0'),
        ('appFontSize', '14', '1'),
        ('workspaceFontFamily', '', '0')
    `;
    await runner.query(query);
  },
};
